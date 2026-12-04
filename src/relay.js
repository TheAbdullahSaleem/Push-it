// Relay fallback for online play. When two players cannot connect directly
// (mobile data, strict routers), their messages go through a free public MQTT
// broker over a secure WebSocket (port 443-style wss), which works on almost
// any network. A tiny MQTT 3.1.1 client: connect, subscribe, publish (QoS 0).

export const RELAY_BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function utf8(s) {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}

function varLen(n) {
  const out = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return out;
}

function packet(header, body) {
  const len = varLen(body.length);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = header;
  out.set(len, 1);
  out.set(body, 1 + len.length);
  return out;
}

export class MqttLink {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.buf = new Uint8Array(0);
    this.nextId = 1;
    this.acks = new Map();
    this.closed = false;
    this.onMessage = () => {};
    this.onClose = () => {};
  }

  /** Opens the socket and logs in. Rejects after timeoutMs. */
  connect(timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close();
        reject(new Error('relay timeout'));
      }, timeoutMs);
      let ws;
      try {
        ws = new WebSocket(this.url, 'mqtt');
      } catch (err) {
        clearTimeout(timer);
        reject(err);
        return;
      }
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      this.connAck = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onopen = () => {
        const id = `pushit3d_${Math.random().toString(36).slice(2, 12)}`;
        // protocol "MQTT" level 4, clean session, keep-alive 30 s
        ws.send(packet(0x10, [...utf8('MQTT'), 4, 0x02, 0, 30, ...utf8(id)]));
      };
      ws.onmessage = (ev) => this.receive(new Uint8Array(ev.data));
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('relay unreachable'));
      };
      ws.onclose = () => {
        clearTimeout(timer);
        clearInterval(this.pinger);
        if (!this.closed) {
          this.closed = true;
          this.onClose();
        }
        reject(new Error('relay closed'));
      };
      this.pinger = setInterval(() => this.raw(new Uint8Array([0xc0, 0])), 20000);
    });
  }

  raw(bytes) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(bytes);
  }

  subscribe(topic, timeoutMs = 5000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('subscribe timeout')), timeoutMs);
      this.acks.set(id, () => {
        clearTimeout(timer);
        resolve();
      });
      this.raw(packet(0x82, [id >> 8, id & 255, ...utf8(topic), 0]));
    });
  }

  publish(topic, obj) {
    const payload = enc.encode(JSON.stringify(obj));
    const head = utf8(topic);
    const body = new Uint8Array(head.length + payload.length);
    body.set(head);
    body.set(payload, head.length);
    this.raw(packet(0x30, body));
  }

  // a WebSocket frame may hold part of a packet or several packets
  receive(bytes) {
    const b = new Uint8Array(this.buf.length + bytes.length);
    b.set(this.buf);
    b.set(bytes, this.buf.length);
    let pos = 0;
    while (pos + 2 <= b.length) {
      let len = 0;
      let mul = 1;
      let i = pos + 1;
      let ok = false;
      for (let k = 0; k < 4 && i < b.length; k++, i++) {
        len += (b[i] & 127) * mul;
        mul *= 128;
        if (!(b[i] & 128)) {
          ok = true;
          i++;
          break;
        }
      }
      if (!ok || i + len > b.length) break;
      this.handle(b[pos], b.subarray(i, i + len));
      pos = i + len;
    }
    this.buf = b.slice(pos);
  }

  handle(header, body) {
    const type = header >> 4;
    if (type === 2) {
      // CONNACK: body[1] is the return code
      if (body[1] === 0 && this.connAck) this.connAck();
      else this.close();
    } else if (type === 9) {
      const id = (body[0] << 8) | body[1];
      const fn = this.acks.get(id);
      this.acks.delete(id);
      if (fn) fn();
    } else if (type === 3) {
      const tl = (body[0] << 8) | body[1];
      const topic = dec.decode(body.subarray(2, 2 + tl));
      let start = 2 + tl;
      if ((header >> 1) & 3) start += 2; // QoS > 0 carries a packet id
      try {
        const msg = JSON.parse(dec.decode(body.subarray(start)));
        if (msg && typeof msg === 'object') this.onMessage(topic, msg);
      } catch (_) {
        /* not ours */
      }
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pinger);
    try {
      this.raw(new Uint8Array([0xe0, 0])); // DISCONNECT
      this.ws && this.ws.close();
    } catch (_) {
      /* ignore */
    }
  }
}
