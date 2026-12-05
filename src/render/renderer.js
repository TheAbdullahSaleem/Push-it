import * as THREE from 'three';
import { THEMES } from '../sim/levels.js';
import { TILE, WARN_TIME } from '../sim/arena.js';
import { introDrop } from '../sim/sim.js';
import { PLAYER_COLORS as PLAYER_RING_COLORS } from '../config.js';
import { createBlob, disposeBlob, rollBlob, setBlobEnvironment } from './blob.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Particles, Rings } from './effects.js';
import { createSky, createAbyss, createDecorations } from './env.js';

const FOV = 46;
const PITCH = THREE.MathUtils.degToRad(50);
const WARN_COLOR = new THREE.Color(0xff3b30);
const POWER_COLORS = { mega: 0xff4d4d, turbo: 0xffd23f, shock: 0x41d9ff };

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();

export class GameRenderer {
  constructor(canvas, { quality = 'high' } = {}) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 900);
    this.camera.position.set(0, 20, 16);
    this.camFocus = new THREE.Vector3();
    this.camDist = 30;
    this.shake = 0;
    this.shakeEnabled = true;
    this.introEnabled = true; // drop-in animation (off for posed cover shots)
    this.focusOffsetZ = 0; // framing tweaks for cover art
    this.viewYaw = 0; // online: the camera turns so each player starts at the bottom
    this.zoom = 1;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.3);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sun.position.set(-12, 26, 10);
    this.sun.shadow.camera.left = -20;
    this.sun.shadow.camera.right = 20;
    this.sun.shadow.camera.top = 20;
    this.sun.shadow.camera.bottom = -20;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 80;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    // soft studio reflections: glass balls, metal skins and a little on everything
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    setBlobEnvironment(this.envTex);
    this.shadowTex = makeShadowTexture();

    this.world = new THREE.Group(); // per-level content
    this.scene.add(this.world);
    this.particles = new Particles(900);
    this.rings = new Rings(14);
    this.scene.add(this.particles.points, this.rings.group);

    this.fighterViews = new Map();
    this.powerupViews = new Map();
    this.sim = null;
    this.time = 0;

    this.buildShowcase();
    this.setQuality(quality);
    this.resize();
  }

  setQuality(q) {
    this.quality = q;
    const high = q === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 2 : 1));
    this.renderer.shadowMap.enabled = high;
    this.sun.castShadow = high;
    this.sun.shadow.mapSize.set(high ? 2048 : 512, high ? 2048 : 512);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    this.scene.traverse((o) => {
      if (o.material) o.material.needsUpdate = true;
    });
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.showCam.aspect = w / h;
    this.showCam.updateProjectionMatrix();
    this.particles.setScale(h * this.renderer.getPixelRatio(), FOV);
    this.viewW = w;
    this.viewH = h;
  }

  // ---------------- level / world ----------------
  setSim(sim) {
    this.clearWorld();
    this.sim = sim;
    this.viewYaw = sim.viewYaw || 0;
    const theme = THEMES[sim.level.theme];
    this.theme = theme;

    this.scene.fog = new THREE.Fog(theme.fog, 45, 190);
    this.hemi.color.set(theme.ambient);
    this.hemi.groundColor.set(theme.ground);
    this.sun.color.set(theme.sun);

    this.sky = createSky(theme);
    this.abyss = createAbyss(theme);
    this.deco = createDecorations(theme, sim.level.size, sim.level.number);
    this.world.add(this.sky, this.abyss, this.deco.group);

    this.buildTiles(sim, theme);
    this.buildHazards(sim, theme);

    for (const f of sim.fighters) {
      const blob = createBlob(f.skin, { shadows: this.quality === 'high' });
      const view = { blob, hidden: false, trailT: 0, landed: false, step: Math.random() * 6 };
      // a soft round shadow on the floor (always, also without real shadows)
      view.shadow = new THREE.Mesh(this.sharedGeo('blobShadow', () => new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.55 }));
      view.shadow.renderOrder = 1;
      this.world.add(view.shadow);
      if (f.human) {
        // solo: yellow ring; party: each player's own colour
        const color = sim.party ? PLAYER_RING_COLORS[f.playerIndex] : 0xffe14d;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.05, 1.3, 40).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
        );
        ring.position.y = 0.04;
        ring.renderOrder = 2;
        blob.root.add(ring);
        view.ring = ring;
      }
      this.world.add(blob.root);
      this.fighterViews.set(f.id, view);
    }

    const R = sim.arena.radius;
    this.camR = R;
    this.camFocus.set(sim.arena.centerX, 0, sim.arena.centerZ);
    this.snapCamera = true;
  }

  clearWorld() {
    for (const view of this.fighterViews.values()) disposeBlob(view.blob);
    this.fighterViews.clear();
    for (const v of this.powerupViews.values()) this.world.remove(v.group);
    this.powerupViews.clear();
    if (this.deco) this.deco.dispose();
    this.world.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && o.isMesh && o.material.dispose && !o.userData.keepMat) o.material.dispose();
    });
    this.world.clear();
    this.particles.clear();
    this.rings.clear();
    this.deco = null;
  }

  buildTiles(sim, theme) {
    const tiles = sim.arena.tiles;
    const n = tiles.length;
    const topGeo = new RoundedBoxGeometry(TILE * 0.97, 0.55, TILE * 0.97, 2, 0.09);
    topGeo.translate(0, -0.275, 0);
    const topMat = new THREE.MeshStandardMaterial({ map: this.tileTexture(), roughness: theme === THEMES.glacier ? 0.15 : 0.75, metalness: theme === THEMES.neon ? 0.3 : 0 });
    const rockGeo = new THREE.CylinderGeometry(TILE * 0.66, TILE * 0.16, 2.2, 6);
    rockGeo.rotateY(Math.PI / 6);
    rockGeo.translate(0, -0.55 - 1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, emissive: theme === THEMES.neon ? 0x2a0a50 : 0x000000 });

    this.tileTop = new THREE.InstancedMesh(topGeo, topMat, n);
    this.tileRock = new THREE.InstancedMesh(rockGeo, rockMat, n);
    this.tileTop.receiveShadow = true;
    this.tileTop.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tileRock.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tileBase = [];
    for (const t of tiles) {
      const checker = (t.i + t.j) & 1;
      const c = new THREE.Color(checker ? theme.tileA : theme.tileB);
      const jitter = ((t.seed % 1000) / 1000 - 0.5) * 0.06;
      c.offsetHSL(0, 0, jitter);
      this.tileBase.push(c);
      this.tileTop.setColorAt(t.index, c);
      const rc = new THREE.Color(t.seed & 1 ? theme.side : theme.sideDark);
      this.tileRock.setColorAt(t.index, rc);
      this.setTileMatrix(t, 0, 0, 0, 1);
    }
    this.tileTop.instanceColor.needsUpdate = true;
    this.tileRock.instanceColor.needsUpdate = true;
    this.world.add(this.tileTop, this.tileRock);

    // glowing rim line for neon worlds
    if (theme === THEMES.neon) {
      this.tileTop.material.emissive = new THREE.Color(0x120830);
    }
    this.tileVersion = -1;
  }

  // soft detail on every tile: speckles and a darker inner edge, tinted by each tile's colour
  tileTexture() {
    if (this._tileTex) return this._tileTex;
    const N = 128;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, N, N);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 140; k++) {
      const v = 225 + Math.floor(rnd() * 30);
      x.fillStyle = `rgba(${v},${v},${v},0.9)`;
      x.beginPath();
      x.ellipse(rnd() * N, rnd() * N, 1 + rnd() * 3, 1 + rnd() * 2, rnd() * 3, 0, Math.PI * 2);
      x.fill();
    }
    const edge = x.createRadialGradient(N / 2, N / 2, N * 0.3, N / 2, N / 2, N * 0.75);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,30,0.16)');
    x.fillStyle = edge;
    x.fillRect(0, 0, N, N);
    x.fillStyle = 'rgba(255,255,255,0.35)';
    x.fillRect(4, 4, N - 8, 3);
    x.fillRect(4, 4, 3, N - 8);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    this._tileTex = t;
    return t;
  }

  setTileMatrix(t, dy, rx, rz, scale) {
    tmpE.set(rx, 0, rz);
    tmpQ.setFromEuler(tmpE);
    tmpV.set(t.x, dy, t.z);
    tmpS.set(scale, scale, scale);
    tmpM.compose(tmpV, tmpQ, tmpS);
    this.tileTop.setMatrixAt(t.index, tmpM);
    this.tileRock.setMatrixAt(t.index, tmpM);
  }

  buildHazards(sim, theme) {
    this.bumperViews = [];
    for (const b of sim.bumpers) {
      const g = new THREE.Group();
      if (b.pivot) {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(b.r, b.r * 1.1, 1.4, 20),
          new THREE.MeshStandardMaterial({ color: 0x555a66, metalness: 0.7, roughness: 0.35 }),
        );
        pillar.position.y = 0.7;
        pillar.castShadow = this.quality === 'high';
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.6, b.r * 0.6, 30, 12), pillar.material);
        shaft.position.y = -15;
        g.add(pillar, shaft);
      } else {
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(b.r, b.r * 1.05, 0.9, 24),
          new THREE.MeshStandardMaterial({ color: 0x5a6070, roughness: 0.4, metalness: 0.3 }),
        );
        base.position.y = 0.45;
        base.castShadow = this.quality === 'high';
        const band = new THREE.Mesh(
          new THREE.TorusGeometry(b.r * 1.0, 0.13, 10, 28),
          new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.3 }),
        );
        band.rotation.x = Math.PI / 2;
        band.position.y = 0.6;
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(b.r * 0.92, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: theme.accent, emissive: theme.accent, emissiveIntensity: 0.25, roughness: 0.3 }),
        );
        cap.position.y = 0.9;
        cap.scale.y = 0.5;
        g.add(base, band, cap);
        g.userData.band = band;
      }
      g.position.set(b.x, 0, b.z);
      this.world.add(g);
      this.bumperViews.push({ b, g, fallT: 0 });
    }

    this.sweeperView = null;
    if (sim.sweeper) {
      const s = sim.sweeper;
      const g = new THREE.Group();
      const segs = 12;
      const segLen = (s.length * 2) / segs;
      const geom = new THREE.CylinderGeometry(s.barRadius, s.barRadius, segLen, 14);
      geom.rotateZ(Math.PI / 2);
      const matA = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.4, metalness: 0.2 });
      const matB = new THREE.MeshStandardMaterial({ color: 0x2b2b35, roughness: 0.4, metalness: 0.2 });
      for (let k = 0; k < segs; k++) {
        const seg = new THREE.Mesh(geom, k % 2 ? matA : matB);
        seg.position.x = -s.length + segLen * (k + 0.5);
        seg.castShadow = this.quality === 'high';
        g.add(seg);
      }
      for (const sgn of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(s.barRadius * 1.3, 14, 10), matA);
        cap.position.x = sgn * s.length;
        g.add(cap);
      }
      g.position.y = 0.55;
      this.world.add(g);
      this.sweeperView = g;
    }
  }

  // ---------------- per-frame ----------------
  /** @param {number} dt real frame time  @param {object|null} focusFighter */
  update(dt) {
    const sim = this.sim;
    if (!sim) return;
    this.time += dt;
    if (this.abyss) this.abyss.material.uniforms.uTime.value = this.time;
    if (this.deco) this.deco.update(this.time, dt);
    this.updateTiles(sim);
    this.updateHazards(sim, dt);
    this.updateFighters(sim, dt);
    this.updatePowerups(sim, dt);
    this.particles.update(dt);
    this.rings.update(dt);
    this.updateCamera(sim, dt);
  }

  updateTiles(sim) {
    const A = sim.arena;
    let dirtyM = false;
    let dirtyC = false;
    const now = sim.time;
    for (const t of A.tiles) {
      if (t.state === 'solid') {
        if (t._shown !== 'solid') {
          this.setTileMatrix(t, 0, 0, 0, 1);
          this.tileTop.setColorAt(t.index, this.tileBase[t.index]);
          t._shown = 'solid';
          dirtyM = dirtyC = true;
        }
        continue;
      }
      if (t.state === 'warn') {
        const left = Math.max(0, t.dieAt - now);
        const freq = 4 + (1 - left / WARN_TIME) * 14;
        const k = 0.5 + 0.5 * Math.sin(this.time * freq * Math.PI);
        tmpC.copy(this.tileBase[t.index]).lerp(WARN_COLOR, 0.25 + 0.6 * k);
        this.tileTop.setColorAt(t.index, tmpC);
        const jig = (1 - left / WARN_TIME) * 0.06;
        this.setTileMatrix(t, Math.sin(this.time * 40 + t.seed) * jig, 0, 0, 1);
        t._shown = 'warn';
        dirtyM = dirtyC = true;
      } else if (t.state === 'falling') {
        const ft = t.fallT;
        const dy = -0.5 * 22 * ft * ft;
        const rx = ((t.seed & 7) - 3.5) * 0.12 * ft;
        const rz = (((t.seed >> 3) & 7) - 3.5) * 0.12 * ft;
        this.setTileMatrix(t, dy, rx, rz, Math.max(0.01, 1 - ft * 0.15));
        if (t._shown !== 'falling') {
          tmpC.copy(this.tileBase[t.index]).lerp(WARN_COLOR, 0.4);
          this.tileTop.setColorAt(t.index, tmpC);
          dirtyC = true;
        }
        t._shown = 'falling';
        dirtyM = true;
      } else if (t.state === 'gone' && t._shown !== 'gone') {
        this.setTileMatrix(t, -200, 0, 0, 0.001);
        t._shown = 'gone';
        dirtyM = true;
      }
    }
    if (dirtyM) {
      this.tileTop.instanceMatrix.needsUpdate = true;
      this.tileRock.instanceMatrix.needsUpdate = true;
    }
    if (dirtyC) this.tileTop.instanceColor.needsUpdate = true;
  }

  updateHazards(sim, dt) {
    for (const v of this.bumperViews) {
      if (!v.b.alive) {
        v.fallT += dt;
        v.g.position.y = -0.5 * 22 * v.fallT * v.fallT;
        v.g.visible = v.g.position.y > -60;
        continue;
      }
      const p = v.b.pulse;
      const s = 1 + p * 0.25;
      v.g.scale.set(s, 1 - p * 0.15, s);
      if (v.g.userData.band) v.g.userData.band.material.emissiveIntensity = 0.3 + p * 2;
    }
    if (this.sweeperView) this.sweeperView.rotation.y = -sim.sweeper.angle;
  }

  updateFighters(sim, dt) {
    for (const f of sim.fighters) {
      const view = this.fighterViews.get(f.id);
      if (!view) continue;
      const { blob } = view;
      const visible = f.state === 'alive' || (f.state === 'falling' && f.y > -40);
      blob.root.visible = visible && !(f.ghost > 0 && Math.floor(this.time * 12) % 2 === 0);
      if (!visible) continue;

      // drop-in during the countdown and after a respawn
      let dropY = 0;
      let dropSq = 0;
      if (sim.frozen && !sim.attract && this.introEnabled) {
        const d = introDrop(sim.introTime, f.id);
        dropY = d.y;
        dropSq = d.squash;
        if (d.landed && !view.landed) {
          view.landed = true;
          this.particles.burst(f.x, 0.2, f.z, { count: 14, color: 0xffffff, speed: 4, up: 2, size: 0.45, life: 0.45, gravity: 4 });
          this.rings.spawn(f.x, 0.08, f.z, { color: 0xffffff, from: 0.6, to: 2.6, dur: 0.35, opacity: 0.6 });
          if (f.human) this.addShake(0.15);
        }
      } else if (f.spawnAt != null && sim.time - f.spawnAt < 0.4) {
        const k = (sim.time - f.spawnAt) / 0.4;
        dropY = 9 * (1 - k * k);
      }
      blob.root.position.set(f.x, f.y + dropY, f.z);
      blob.animal.rotation.y = f.facing;
      if (view.shadow) {
        const onFloor = f.state === 'alive' && f.y > -0.5;
        view.shadow.visible = onFloor;
        if (onFloor) {
          const lift = Math.min(1, Math.max(0, dropY) / 10);
          view.shadow.position.set(f.x + 0.12 * f.radius, 0.035, f.z + 0.12 * f.radius);
          view.shadow.scale.setScalar(f.radius * (1 - lift * 0.5));
          view.shadow.material.opacity = 0.55 * (1 - lift * 0.7);
        }
      }

      const speed = Math.hypot(f.vx, f.vz);
      const sq = Math.max(f.squash, dropSq);
      const bob = f.state === 'alive' ? Math.abs(Math.sin(this.time * 12 + f.id)) * Math.min(1, speed / 8) * 0.06 : 0;
      const r = f.radius;
      blob.squash.scale.set(r * (1 + sq * 0.18), r * (1 - sq * 0.25 + bob), r * (1 + sq * 0.18));
      // the ball rolls; the rider leans into the motion and waddles
      if (f.state === 'alive') rollBlob(blob, f.vx, f.vz, dt, r);
      blob.rider.rotation.x = Math.min(0.3, speed * 0.03);
      const walk = Math.min(1, speed / 5);
      view.step += dt * (6 + speed * 1.6);
      blob.rider.position.y = 0.08 + Math.abs(Math.sin(view.step)) * 0.07 * walk;
      blob.rider.rotation.z = Math.sin(view.step) * 0.12 * walk;
      blob.feet[0].position.z = 0.08 + Math.sin(view.step) * 0.12 * walk;
      blob.feet[1].position.z = 0.08 - Math.sin(view.step) * 0.12 * walk;
      if (f.state === 'falling') {
        blob.squash.rotation.x += dt * 0;
        blob.root.rotation.z = Math.sin(this.time * 9 + f.id) * 0.4;
      } else {
        blob.root.rotation.z = 0;
      }

      // emissive glow for active power-ups
      const glow = f.mega > 0 ? POWER_COLORS.mega : f.turbo > 0 ? POWER_COLORS.turbo : null;
      if (glow) {
        const k = 0.25 + 0.2 * Math.sin(this.time * 10);
        blob.mat.emissive.set(glow).multiplyScalar(k);
        blob.bandMat.emissive.set(glow).multiplyScalar(k * 2.5);
      } else if (f.skin.emissive) {
        blob.mat.emissive.set(f.skin.emissive);
        blob.bandMat.emissive.set(f.skin.emissive);
      } else {
        blob.mat.emissive.setRGB(0, 0, 0);
        blob.bandMat.emissive.setRGB(0, 0, 0);
      }

      if (blob.acc.userData.spin) blob.acc.userData.spin.rotation.z += dt * 1.5;
      if (blob.acc.userData.blink) blob.acc.userData.blink.visible = Math.floor(this.time * 2 + f.id) % 2 === 0;

      if (view.ring) {
        view.ring.visible = f.state === 'alive';
        view.ring.material.opacity = 0.55 + 0.3 * Math.sin(this.time * 5);
        view.ring.scale.setScalar(1 / Math.max(0.5, r) * r);
      }

      // dash / turbo trail
      if (f.state === 'alive' && (f.dashT > 0 || (f.turbo > 0 && speed > 4))) {
        view.trailT -= dt;
        if (view.trailT <= 0) {
          view.trailT = 0.02;
          const c = f.dashT > 0 ? 0xffffff : POWER_COLORS.turbo;
          this.particles.emit(f.x - f.vx * 0.03, f.y + r * 0.9, f.z - f.vz * 0.03, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), c, r * 1.1, 0.35, 0);
        }
      }
    }
  }

  updatePowerups(sim, dt) {
    const live = new Set();
    for (const p of sim.powerups) {
      live.add(p.id);
      let v = this.powerupViews.get(p.id);
      if (!v) {
        v = this.createPowerupView(p.kind);
        this.powerupViews.set(p.id, v);
        this.world.add(v.group);
        this.rings.spawn(p.x, 0.08, p.z, { color: POWER_COLORS[p.kind], from: 2.5, to: 0.4, dur: 0.5 });
      }
      const t = this.time;
      const appear = Math.min(1, p.age * 3);
      const fade = p.age > 10 ? (Math.floor(t * 10) % 2 ? 0.3 : 1) : 1;
      v.group.position.set(p.x, 0, p.z);
      v.icon.position.y = 1.1 + Math.sin(t * 3 + p.id) * 0.18;
      v.icon.rotation.y += dt * 2;
      v.icon.scale.setScalar(appear * fade);
      v.disc.material.opacity = 0.35 + 0.2 * Math.sin(t * 6);
    }
    for (const [id, v] of this.powerupViews) {
      if (!live.has(id)) {
        this.world.remove(v.group);
        v.group.traverse((o) => {
          if (o.material) o.material.dispose();
        });
        this.powerupViews.delete(id);
      }
    }
  }

  createPowerupView(kind) {
    const group = new THREE.Group();
    const color = POWER_COLORS[kind];
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2 });
    const icon = new THREE.Group();
    if (kind === 'mega') {
      const bar = new THREE.Mesh(this.sharedGeo('pbar', () => new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8).rotateZ(Math.PI / 2)), mat);
      const w1 = new THREE.Mesh(this.sharedGeo('pw', () => new THREE.CylinderGeometry(0.28, 0.28, 0.22, 16).rotateZ(Math.PI / 2)), mat);
      w1.position.x = -0.42;
      const w2 = w1.clone();
      w2.position.x = 0.42;
      icon.add(bar, w1, w2);
    } else if (kind === 'turbo') {
      const bolt = new THREE.Mesh(this.sharedGeo('bolt', () => {
        const s = new THREE.Shape();
        s.moveTo(0.1, 0.55);
        s.lineTo(-0.3, -0.05);
        s.lineTo(-0.02, -0.05);
        s.lineTo(-0.15, -0.55);
        s.lineTo(0.3, 0.08);
        s.lineTo(0.02, 0.08);
        s.closePath();
        const gg = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false });
        gg.translate(0, 0, -0.08);
        return gg;
      }), mat);
      icon.add(bolt);
    } else {
      const core = new THREE.Mesh(this.sharedGeo('core', () => new THREE.SphereGeometry(0.24, 16, 12)), mat);
      const ring = new THREE.Mesh(this.sharedGeo('pring', () => new THREE.TorusGeometry(0.45, 0.06, 8, 32)), mat);
      const ring2 = ring.clone();
      ring2.rotation.x = Math.PI / 2;
      icon.add(core, ring, ring2);
    }
    group.add(icon);
    const disc = new THREE.Mesh(
      this.sharedGeo('pdisc', () => new THREE.CircleGeometry(0.75, 32).rotateX(-Math.PI / 2)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    disc.position.y = 0.03;
    group.add(disc);
    return { group, icon, disc };
  }

  sharedGeo(name, make) {
    this._geo = this._geo || {};
    if (!this._geo[name]) {
      this._geo[name] = make();
      this._geo[name].userData.shared = true;
    }
    return this._geo[name];
  }

  updateCamera(sim, dt) {
    const A = sim.arena;
    const focusF = sim.player && sim.player.state === 'alive' ? sim.player : null;
    const targetR = Math.max(5.5, A.radius);
    const k = this.snapCamera ? 1 : 1 - Math.exp(-dt * 2.5);
    this.camR += (targetR - this.camR) * (this.snapCamera ? 1 : 1 - Math.exp(-dt * 0.8));

    let fx = A.centerX;
    let fz = A.centerZ;
    if (focusF) {
      fx += (focusF.x - A.centerX) * 0.3;
      fz += (focusF.z - A.centerZ) * 0.3;
    }
    fz += this.focusOffsetZ;
    this.camFocus.x += (fx - this.camFocus.x) * k;
    this.camFocus.z += (fz - this.camFocus.z) * k;
    this.snapCamera = false;

    const R = this.camR + 1.8;
    const halfV = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    const aspect = this.camera.aspect;
    const distW = R / (halfV * aspect);
    const distH = (R * 0.95) / halfV;
    const D = Math.max(distW, distH) * 1.02 * this.zoom;
    this.camDist = D;

    const back = Math.cos(PITCH) * D;
    this.camera.position.set(this.camFocus.x + Math.sin(this.viewYaw) * back, Math.sin(PITCH) * D, this.camFocus.z + Math.cos(this.viewYaw) * back);
    this.camera.lookAt(this.camFocus.x, -1.2, this.camFocus.z);
    if (this.shake > 0 && this.shakeEnabled) {
      const s = this.shake * 0.5;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);

    // keep the shadow camera centred on the action
    this.sun.position.set(this.camFocus.x - 12, 26, this.camFocus.z + 10);
    this.sun.target.position.set(this.camFocus.x, 0, this.camFocus.z);
  }

  addShake(a) {
    this.shake = Math.min(1.2, this.shake + a);
  }

  // ---------------- event visuals ----------------
  handleEvent(e, sim) {
    const fighter = (id) => sim.fighters[id];
    switch (e.type) {
      case 'hit': {
        const p = Math.min(1, e.power / 16);
        this.particles.burst(e.x, 1, e.z, { count: 6 + Math.round(p * 14), color: 0xffffff, speed: 4 + p * 8, up: 3, size: 0.35, life: 0.4 });
        if (p > 0.4) this.rings.spawn(e.x, 0.6, e.z, { color: 0xffffff, from: 0.4, to: 1.5 + p * 2, dur: 0.3, opacity: 0.6 });
        break;
      }
      case 'smash': {
        const v = fighter(e.vic);
        const col = v ? v.skin.color : 0xffffff;
        this.particles.burst(e.x, 1, e.z, { count: 26, colors: [0xffffff, 0xffe14d, col], speed: 12, up: 5, size: 0.45, life: 0.55 });
        this.rings.spawn(e.x, 0.5, e.z, { color: 0xffe14d, from: 0.5, to: 4, dur: 0.35 });
        break;
      }
      case 'dash': {
        const f = fighter(e.id);
        this.particles.burst(e.x - e.dx * 0.6, 0.3, e.z - e.dz * 0.6, { count: 10, color: 0xeeeeee, speed: 3, up: 1.5, size: 0.4, life: 0.35, gravity: 2 });
        if (f) this.rings.spawn(f.x, 0.1, f.z, { color: 0xffffff, from: 0.6, to: 2.2, dur: 0.25, opacity: 0.5 });
        break;
      }
      case 'bump':
        this.particles.burst(e.x, 0.9, e.z, { count: 14, color: this.theme.accent, speed: 7, up: 3, size: 0.35, life: 0.4 });
        break;
      case 'sweep':
        this.particles.burst(e.x, 0.8, e.z, { count: 10, color: 0xffd23f, speed: 6, up: 3, size: 0.3, life: 0.4 });
        break;
      case 'fall': {
        const f = fighter(e.id);
        if (f) this.particles.burst(e.x, 0.2, e.z, { count: 10, color: this.theme.tileA, speed: 3, up: 2, size: 0.4, life: 0.5 });
        break;
      }
      case 'out': {
        const f = fighter(e.id);
        if (!f) break;
        const y = this.abyss ? this.abyss.position.y + 0.3 : -18;
        const lava = this.theme.abyssStyle === 'lava';
        this.particles.burst(f.x, y, f.z, {
          count: 34,
          colors: lava ? [0xffb000, 0xff4a00, 0xffe080] : [0xffffff, this.theme.abyssB, f.skin.color],
          speed: 6, up: 14, size: 1.0, life: 1.1, gravity: 22,
        });
        this.rings.spawn(f.x, y + 0.1, f.z, { color: lava ? 0xffc040 : 0xffffff, from: 1, to: 7, dur: 0.8 });
        break;
      }
      case 'powerup': {
        const col = POWER_COLORS[e.kind];
        this.particles.burst(e.x, 1.2, e.z, { count: 26, color: col, speed: 6, up: 6, size: 0.45, life: 0.7 });
        if (e.kind === 'shock') {
          this.rings.spawn(e.x, 0.3, e.z, { color: col, from: 1, to: 15, dur: 0.6 });
          this.rings.spawn(e.x, 0.6, e.z, { color: 0xffffff, from: 0.5, to: 11, dur: 0.45 });
        } else {
          this.rings.spawn(e.x, 0.2, e.z, { color: col, from: 0.5, to: 3.5, dur: 0.4 });
        }
        break;
      }
      case 'respawn':
        this.particles.burst(e.x, 1, e.z, { count: 30, color: 0xffe14d, speed: 5, up: 7, size: 0.4, life: 0.8 });
        this.rings.spawn(e.x, 0.1, e.z, { color: 0xffe14d, from: 4, to: 0.5, dur: 0.5 });
        break;
      case 'tileDrop':
        break;
      default:
        break;
    }
  }

  confetti(x, z) {
    const colors = [0xff4d6d, 0xffd23f, 0x41d9ff, 0x7bd65a, 0xb36bff, 0xffffff];
    for (let k = 0; k < 5; k++) {
      this.particles.burst(x + (Math.random() - 0.5) * 6, 6 + Math.random() * 3, z + (Math.random() - 0.5) * 6, {
        count: 28, colors, speed: 7, up: 7, size: 0.45, life: 1.8, gravity: 9,
      });
    }
  }

  // ---------------- projection helper for DOM popups ----------------
  worldToScreen(x, y, z) {
    tmpV.set(x, y, z).project(this.camera);
    return {
      x: (tmpV.x * 0.5 + 0.5) * this.viewW,
      y: (-tmpV.y * 0.5 + 0.5) * this.viewH,
      visible: tmpV.z < 1,
    };
  }

  // ---------------- skin showcase ----------------
  buildShowcase() {
    this.showScene = new THREE.Scene();
    this.showScene.background = makeBackdrop();
    this.showCam = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
    this.showCam.position.set(0, 3.2, 9.5);
    this.showCam.lookAt(0, 1.5, 0);
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x403060, 1.6);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(3, 6, 5);
    const rim = new THREE.DirectionalLight(0xb38bff, 2.2);
    rim.position.set(-4, 3, -4);
    this.showScene.add(hemi, key, rim);
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(1.8, 2.1, 0.6, 48),
      new THREE.MeshPhysicalMaterial({ color: 0x232a66, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.25, envMap: this.envTex, envMapIntensity: 0.45 }),
    );
    ped.position.y = -0.3;
    const pedRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.05, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0x8ff0ff, emissive: 0x3ccfff, emissiveIntensity: 1.4 }),
    );
    pedRing.rotation.x = Math.PI / 2;
    pedRing.position.y = 0.01;
    this.showScene.add(ped, pedRing);
    this.showBlob = null;
    this.showSkinId = null;
    this.showcaseOn = false;
  }

  setShowcase(skin, locked) {
    if (this.showSkinId !== skin.id || this.showLocked !== locked) {
      if (this.showBlob) {
        this.showScene.remove(this.showBlob.root);
        disposeBlob(this.showBlob);
      }
      const look = locked ? { ...skin, color: 0x1a1a24, emissive: 0x000000, metal: 0.2 } : skin;
      this.showBlob = createBlob(look, { shadows: false });
      this.showBlob.squash.scale.setScalar(1.25);
      this.showScene.add(this.showBlob.root);
      this.showSkinId = skin.id;
      this.showLocked = locked;
      this.showPop = 0.5;
    }
    this.showcaseOn = true;
  }

  /** A small transparent portrait of a skin's animal (data URL), made once per skin. */
  skinThumb(skin) {
    this._thumbs = this._thumbs || new Map();
    const key = `${skin.id}|${skin.color}`;
    if (this._thumbs.has(key)) return this._thumbs.get(key);
    const S = 192;
    if (!this._thumbRT) {
      this._thumbRT = new THREE.WebGLRenderTarget(S, S);
      this._thumbRT.texture.colorSpace = THREE.SRGBColorSpace;
      this._thumbScene = new THREE.Scene();
      const key1 = new THREE.DirectionalLight(0xffffff, 2.8);
      key1.position.set(2, 5, 6);
      const rim = new THREE.DirectionalLight(0xb9d8ff, 1.6);
      rim.position.set(-4, 2, -3);
      this._thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x445080, 1.5), key1, rim);
      this._thumbCam = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
      this._thumbCam.position.set(0, 1.5, 5.4);
      this._thumbCam.lookAt(0, 1, 0);
      this._thumbPx = new Uint8Array(S * S * 4);
    }
    let url = null;
    const blob = createBlob(skin, { shadows: false });
    try {
      blob.animal.rotation.y = 0.35;
      blob.roll.rotation.set(0.35, 0.6, 0);
      this._thumbScene.add(blob.root);
      const r = this.renderer;
      const prevRT = r.getRenderTarget();
      const prevColor = r.getClearColor(new THREE.Color());
      const prevAlpha = r.getClearAlpha();
      r.setRenderTarget(this._thumbRT);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(this._thumbScene, this._thumbCam);
      r.readRenderTargetPixels(this._thumbRT, 0, 0, S, S, this._thumbPx);
      r.setRenderTarget(prevRT);
      r.setClearColor(prevColor, prevAlpha);
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) img.data.set(this._thumbPx.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4); // flip
      ctx.putImageData(img, 0, 0);
      url = c.toDataURL('image/png');
    } catch (err) {
      console.warn('[render] skin portrait failed', err);
    } finally {
      this._thumbScene.remove(blob.root);
      disposeBlob(blob);
    }
    this._thumbs.set(key, url);
    return url;
  }

  hideShowcase() {
    this.showcaseOn = false;
  }

  render(dt = 0) {
    if (this.showcaseOn && this.showBlob) {
      this.showPop = Math.max(0, (this.showPop || 0) - dt * 2);
      const b = this.showBlob;
      b.root.rotation.y += dt * 0.9;
      const p = this.showPop;
      const s = 1.25 * (1 + Math.sin(p * 12) * p * 0.25);
      b.squash.scale.set(s, s * (1 - p * 0.2), s);
      b.root.position.y = Math.abs(Math.sin(this.time * 2.2)) * 0.15;
      if (b.acc.userData.spin) b.acc.userData.spin.rotation.z += dt * 1.5;
      // frame the pedestal so it stays in view on portrait screens too
      // landscape: blob on the left half (panel on the right); portrait: blob on top
      const aspect = this.showCam.aspect;
      if (aspect >= 1) {
        this.showCam.position.set(0, 3.6, 13);
        this.showCam.lookAt(2.3 * Math.min(1.4, aspect / 1.4), 1.3, 0);
      } else {
        this.showCam.position.set(0, 3.2, 9.5 / aspect);
        this.showCam.lookAt(0, 0.6, 0);
      }
      this.renderer.render(this.showScene, this.showCam);
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }
}

// skins screen: deep night-blue with a soft glow behind the pedestal
function makeBackdrop() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 288;
  const x = c.getContext('2d');
  const base = x.createLinearGradient(0, 0, 0, 288);
  base.addColorStop(0, '#1b2160');
  base.addColorStop(1, '#0b0d26');
  x.fillStyle = base;
  x.fillRect(0, 0, 512, 288);
  for (const [cx, cy, r, col] of [[150, 150, 170, 'rgba(95,227,255,0.28)'], [110, 230, 120, 'rgba(255,111,181,0.18)'], [420, 60, 160, 'rgba(120,90,255,0.18)']]) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 512, 288);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const grd = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(10,10,30,0.85)');
  grd.addColorStop(0.55, 'rgba(10,10,30,0.45)');
  grd.addColorStop(1, 'rgba(10,10,30,0)');
  x.fillStyle = grd;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
