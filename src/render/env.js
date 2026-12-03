import * as THREE from 'three';

// Procedural environment: gradient sky dome, animated abyss (water / lava / neon
// grid), floating rocks, clouds and ambient particles. Everything is generated.

const ABYSS_STYLE = { water: 0, lava: 1, grid: 2 };

export function createSky(theme) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color(theme.skyTop) },
      bottom: { value: new THREE.Color(theme.skyBottom) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 bottom;
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y * 1.4 + 0.25, 0.0, 1.0);
        gl_FragColor = vec4(mix(bottom, top, pow(h, 0.8)), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  mesh.renderOrder = -10;
  return mesh;
}

export function createAbyss(theme) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      colA: { value: new THREE.Color(theme.abyssA) },
      colB: { value: new THREE.Color(theme.abyssB) },
      fogCol: { value: new THREE.Color(theme.fog) },
      uStyle: { value: ABYSS_STYLE[theme.abyssStyle] ?? 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vXZ;
      varying float vDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 colA;
      uniform vec3 colB;
      uniform vec3 fogCol;
      uniform int uStyle;
      varying vec2 vXZ;
      varying float vDist;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec3 col;
        if (uStyle == 1) {
          float n = noise(vXZ * 0.12 + vec2(uTime * 0.05, uTime * 0.03)) * 0.6 + noise(vXZ * 0.35 - uTime * 0.1) * 0.4;
          float crack = smoothstep(0.45, 0.55, n);
          col = mix(colA * 0.55, colB * 1.4, crack);
        } else if (uStyle == 2) {
          vec2 g = abs(fract(vXZ * 0.18 + vec2(0.0, uTime * 0.15)) - 0.5);
          float line = 1.0 - smoothstep(0.0, 0.04, min(g.x, g.y));
          col = mix(colA, colB, line);
        } else {
          float w = noise(vXZ * 0.15 + uTime * 0.08) * 0.5 + noise(vXZ * 0.4 - uTime * 0.12) * 0.5;
          float spark = smoothstep(0.72, 0.8, w);
          col = mix(colA, colB, w) + spark * 0.25;
        }
        float f = smoothstep(30.0, 170.0, vDist);
        col = mix(col, fogCol, f);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(700, 700, 1, 1), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -18;
  return mesh;
}

function rand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createDecorations(theme, arenaSize, seed = 7) {
  const r = rand(seed * 97 + 11);
  const group = new THREE.Group();
  const animated = [];

  // floating rock islands
  const rockMat = new THREE.MeshStandardMaterial({ color: theme.rock, roughness: 0.9, flatShading: true });
  const topMat = new THREE.MeshStandardMaterial({ color: theme.tileA, roughness: 0.8, flatShading: true });
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + r() * 0.5;
    const dist = arenaSize + 10 + r() * 30;
    const s = 1.2 + r() * 2.8;
    const isle = new THREE.Group();
    const rock = new THREE.Mesh(new THREE.ConeGeometry(s, s * 2.2, 6, 1), rockMat);
    rock.rotation.x = Math.PI;
    rock.position.y = -s * 1.1;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(s, s * 0.95, s * 0.35, 6), topMat);
    isle.add(rock, top);
    isle.position.set(Math.cos(a) * dist, -9 + r() * 6, Math.sin(a) * dist);
    isle.rotation.y = r() * Math.PI;
    group.add(isle);
    animated.push({ obj: isle, baseY: isle.position.y, phase: r() * 6.28, amp: 0.4 + r() * 0.6, speed: 0.3 + r() * 0.4 });
  }

  // clouds
  if (theme.deco === 'clouds' || theme.deco === 'snow') {
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0x666666, flatShading: true });
    const puff = new THREE.IcosahedronGeometry(1, 1);
    for (let k = 0; k < 12; k++) {
      const cloud = new THREE.Group();
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const p = new THREE.Mesh(puff, cloudMat);
        const s = 1.5 + r() * 1.8;
        p.scale.set(s, s * 0.7, s);
        p.position.set(i * 1.8 - n, r() * 0.8, r() * 1.2);
        cloud.add(p);
      }
      const a = r() * Math.PI * 2;
      const dist = arenaSize + 18 + r() * 50;
      cloud.position.set(Math.cos(a) * dist, -10 + r() * 22, Math.sin(a) * dist);
      cloud.rotation.y = r() * Math.PI;
      group.add(cloud);
      animated.push({ obj: cloud, drift: 0.3 + r() * 0.6, angle: a, dist, baseY: cloud.position.y });
    }
  }

  // ambient particles: embers rise, snow falls, stars twinkle
  let ambient = null;
  if (theme.deco === 'embers' || theme.deco === 'snow' || theme.deco === 'stars') {
    const count = theme.deco === 'stars' ? 500 : 260;
    const pos = new Float32Array(count * 3);
    const spread = theme.deco === 'stars' ? 380 : arenaSize + 30;
    for (let i = 0; i < count; i++) {
      if (theme.deco === 'stars') {
        const u = r() * Math.PI * 2;
        const v = 0.05 + r() * 0.9;
        pos[i * 3] = Math.cos(u) * Math.cos(v) * spread * 0.95;
        pos[i * 3 + 1] = Math.sin(v) * spread * 0.95;
        pos[i * 3 + 2] = Math.sin(u) * Math.cos(v) * spread * 0.95;
      } else {
        pos[i * 3] = (r() - 0.5) * spread * 2;
        pos[i * 3 + 1] = -18 + r() * 34;
        pos[i * 3 + 2] = (r() - 0.5) * spread * 2;
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const color = theme.deco === 'embers' ? 0xffa040 : 0xffffff;
    const mat = new THREE.PointsMaterial({
      color,
      size: theme.deco === 'stars' ? 1.6 : 0.22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      fog: theme.deco !== 'stars',
    });
    ambient = new THREE.Points(geom, mat);
    ambient.frustumCulled = false;
    ambient.userData = { kind: theme.deco, spread };
    group.add(ambient);
  }

  function update(t, dt) {
    for (const a of animated) {
      if (a.drift) {
        a.angle += (a.drift * dt) / a.dist;
        a.obj.position.x = Math.cos(a.angle) * a.dist;
        a.obj.position.z = Math.sin(a.angle) * a.dist;
      } else {
        a.obj.position.y = a.baseY + Math.sin(t * a.speed + a.phase) * a.amp;
        a.obj.rotation.y += dt * 0.05;
      }
    }
    if (ambient) {
      const kind = ambient.userData.kind;
      if (kind === 'stars') {
        ambient.material.opacity = 0.7 + Math.sin(t * 1.3) * 0.15;
        return;
      }
      const p = ambient.geometry.attributes.position;
      const arr = p.array;
      const dir = kind === 'embers' ? 2.2 : -1.6;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += dir * dt;
        arr[i] += Math.sin(t + i) * dt * 0.3;
        if (arr[i + 1] > 16) arr[i + 1] = -18;
        if (arr[i + 1] < -18) arr[i + 1] = 16;
      }
      p.needsUpdate = true;
    }
  }

  function dispose() {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  return { group, update, dispose };
}
