/**
 * A direct browser-to-browser link (WebRTC data channels). The two players swap
 * their connection details through the Firebase room; after that, game traffic
 * goes straight between them, with no server in the middle.
 *
 * Two channels: 'r' is reliable and ordered (lobby, round start, results), 'u' is
 * unordered and never resent (world snapshots, stick input), so a lost packet
 * never holds up the newer ones behind it.
 */
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const GATHER_MS = 2500; // send what we have by then

export function directLinksSupported() {
  return typeof RTCPeerConnection === 'function';
}

export class DirectLink {
  /**
   * @param {(desc: {type: string, sdp: string}) => void} signal sends our details to the other side
   * @param {(msg: object) => void} onData
   * @param {(ready: boolean) => void} onReady
   */
  constructor(signal, onData, onReady = () => {}) {
    this.signal = signal;
    this.onData = onData;
    this.onReady = onReady;
    this.ready = false;
    this.closed = false;
    this.ch = {};
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc.ondatachannel = (ev) => this.useChannel(ev.channel);
    this.pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(this.pc.connectionState)) this.setReady(false);
    };
  }

  /** The joiner starts: makes the channels and an offer. */
  async start() {
    this.useChannel(this.pc.createDataChannel('r', { ordered: true }));
    this.useChannel(this.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.sendDetails();
  }

  /** Details from the other side: an offer (we answer it) or the answer to ours. */
  async receive(desc) {
    if (this.closed || !desc || !desc.type || typeof desc.sdp !== 'string') return;
    await this.pc.setRemoteDescription(desc);
    if (desc.type === 'offer') {
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      await this.sendDetails();
    }
  }

  // one message with every address found, instead of a trickle of them
  async sendDetails() {
    const pc = this.pc;
    if (pc.iceGatheringState !== 'complete') {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, GATHER_MS);
        pc.addEventListener('icegatheringstatechange', () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(timer);
            resolve();
          }
        });
      });
    }
    if (this.closed) return;
    const d = pc.localDescription;
    this.signal({ type: d.type, sdp: d.sdp });
  }

  useChannel(c) {
    this.ch[c.label] = c;
    c.onopen = () => this.setReady(this.isOpen());
    c.onclose = () => this.setReady(false);
    c.onmessage = (ev) => {
      let m = null;
      try {
        m = JSON.parse(ev.data);
      } catch (_) {
        return;
      }
      if (m && typeof m === 'object') this.onData(m);
    };
  }

  isOpen() {
    return ['r', 'u'].every((k) => this.ch[k] && this.ch[k].readyState === 'open');
  }

  setReady(v) {
    if (this.closed && v) return;
    if (this.ready === v) return;
    this.ready = v;
    this.onReady(v);
  }

  /** false if the link is not open (the caller then uses the database). */
  send(msg, fast) {
    if (!this.ready) return false;
    const c = this.ch[fast ? 'u' : 'r'];
    if (!c || c.readyState !== 'open') return false;
    try {
      c.send(JSON.stringify(msg));
      return true;
    } catch (_) {
      return false;
    }
  }

  close() {
    this.closed = true;
    this.setReady(false);
    try {
      this.pc.close();
    } catch (_) {
      /* already closed */
    }
  }
}
