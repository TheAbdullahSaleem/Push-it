import * as THREE from 'three';

// GPU-light particle system: one Points draw call, CPU-simulated, with per-particle
// size, color and fade. Used for hits, dashes, splashes, confetti and pickups.
export class Particles {
  constructor(max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.cursor = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geom.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geom.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute vec4 pcolor;
        attribute float psize;
        uniform float uScale;
        varying vec4 vColor;
        void main() {
          vColor = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float a = vColor.a * smoothstep(0.5, 0.25, d);
          gl_FragColor = vec4(vColor.rgb, a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geom, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.geom = geom;
    this.tmpColor = new THREE.Color();
  }

  setScale(heightPx, fovDeg) {
    this.material.uniforms.uScale.value = heightPx / 2 / Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  }

  emit(x, y, z, vx, vy, vz, color, size, life, gravity = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.tmpColor.set(color);
    this.col[i * 4] = this.tmpColor.r;
    this.col[i * 4 + 1] = this.tmpColor.g;
    this.col[i * 4 + 2] = this.tmpColor.b;
    this.col[i * 4 + 3] = 1;
    this.size[i] = size;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = gravity;
  }

  burst(x, y, z, { count = 16, color = 0xffffff, colors = null, speed = 6, up = 3, size = 0.35, life = 0.6, gravity = 12, spread = 1 } = {}) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      const c = colors ? colors[k % colors.length] : color;
      this.emit(
        x + (Math.random() - 0.5) * 0.3 * spread,
        y + (Math.random() - 0.5) * 0.3 * spread,
        z + (Math.random() - 0.5) * 0.3 * spread,
        Math.cos(a) * s,
        up * (0.4 + Math.random() * 0.8),
        Math.sin(a) * s,
        c,
        size * (0.6 + Math.random() * 0.8),
        life * (0.6 + Math.random() * 0.6),
        gravity,
      );
    }
  }

  update(dt) {
    const { pos, vel, life, maxLife, col, size, baseSize, grav } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -9999;
        col[i * 4 + 3] = 0;
        continue;
      }
      vel[i * 3 + 1] -= grav[i] * dt;
      const drag = Math.exp(-1.5 * dt);
      vel[i * 3] *= drag;
      vel[i * 3 + 2] *= drag;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const t = life[i] / maxLife[i];
      col[i * 4 + 3] = Math.min(1, t * 2);
      size[i] = baseSize[i] * (0.4 + 0.6 * t);
    }
    this.geom.attributes.position.needsUpdate = true;
    this.geom.attributes.pcolor.needsUpdate = true;
    this.geom.attributes.psize.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    for (let i = 0; i < this.max; i++) {
      this.pos[i * 3 + 1] = -9999;
      this.col[i * 4 + 3] = 0;
    }
  }
}

// Expanding flat rings for impacts and shockwaves.
export class Rings {
  constructor(count = 12) {
    this.group = new THREE.Group();
    this.items = [];
    const geom = new THREE.RingGeometry(0.85, 1, 48);
    geom.rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.items.push({ mesh, t: 0, dur: 1, from: 1, to: 2 });
    }
    this.cursor = 0;
  }

  spawn(x, y, z, { color = 0xffffff, from = 0.5, to = 4, dur = 0.45, opacity = 0.9 } = {}) {
    const it = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    it.t = 0;
    it.dur = dur;
    it.from = from;
    it.to = to;
    it.opacity = opacity;
    it.mesh.position.set(x, y, z);
    it.mesh.material.color.set(color);
    it.mesh.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.mesh.visible) continue;
      it.t += dt;
      const k = it.t / it.dur;
      if (k >= 1) {
        it.mesh.visible = false;
        continue;
      }
      const e = 1 - (1 - k) * (1 - k);
      const s = it.from + (it.to - it.from) * e;
      it.mesh.scale.set(s, 1, s);
      it.mesh.material.opacity = it.opacity * (1 - k);
    }
  }

  clear() {
    for (const it of this.items) it.mesh.visible = false;
  }
}
