import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Procedural "blob" fighters: a glossy sphere with eyes and an optional accessory.
// The root group sits on the floor; `squash` scales from the floor up.

const geo = {};
function g(name, make) {
  if (!geo[name]) geo[name] = make();
  return geo[name];
}

const sharedMats = {};
function m(name, make) {
  if (!sharedMats[name]) sharedMats[name] = make();
  return sharedMats[name];
}

function addAccessory(parent, acc, skin) {
  const group = new THREE.Group();
  const gold = () => m('gold', () => new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.7, roughness: 0.3, emissive: 0x332200 }));
  switch (acc) {
    case 'crown': {
      const band = new THREE.Mesh(g('crownBand', () => new THREE.CylinderGeometry(0.5, 0.55, 0.3, 20, 1, true)), gold());
      band.position.y = 1.95;
      group.add(band);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(g('crownSpike', () => new THREE.ConeGeometry(0.11, 0.3, 6)), gold());
        spike.position.set(Math.cos(a) * 0.5, 2.24, Math.sin(a) * 0.5);
        group.add(spike);
        const gem = new THREE.Mesh(g('gem', () => new THREE.OctahedronGeometry(0.07)), m('gemRed', () => new THREE.MeshStandardMaterial({ color: 0xff2a55, emissive: 0x550011, roughness: 0.2 })));
        gem.position.set(Math.cos(a) * 0.53, 1.95, Math.sin(a) * 0.53);
        group.add(gem);
      }
      group.rotation.z = 0.12;
      break;
    }
    case 'horns': {
      const mat = m('horn', () => new THREE.MeshStandardMaterial({ color: 0xfff3e0, roughness: 0.5 }));
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(g('horn', () => new THREE.ConeGeometry(0.16, 0.6, 10)), mat);
        horn.position.set(0.48 * s, 1.82, 0.05);
        horn.rotation.z = -0.55 * s;
        group.add(horn);
      }
      break;
    }
    case 'halo': {
      const halo = new THREE.Mesh(
        g('halo', () => new THREE.TorusGeometry(0.5, 0.07, 10, 32)),
        m('haloMat', () => new THREE.MeshStandardMaterial({ color: 0xfff2a8, emissive: 0xffd84a, emissiveIntensity: 1.2, roughness: 0.3 })),
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 2.45;
      group.add(halo);
      group.userData.spin = halo;
      break;
    }
    case 'antenna': {
      const stick = new THREE.Mesh(g('stick', () => new THREE.CylinderGeometry(0.04, 0.04, 0.55, 6)), m('stickMat', () => new THREE.MeshStandardMaterial({ color: 0x555a66, metalness: 0.6, roughness: 0.4 })));
      stick.position.y = 2.18;
      const ball = new THREE.Mesh(g('ball', () => new THREE.SphereGeometry(0.13, 12, 10)), m('ballMat', () => new THREE.MeshStandardMaterial({ color: 0xff3355, emissive: 0xff1133, emissiveIntensity: 1.5 })));
      ball.position.y = 2.5;
      group.add(stick, ball);
      group.userData.blink = ball;
      break;
    }
    case 'cap': {
      const capMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
      const top = new THREE.Mesh(g('capTop', () => new THREE.SphereGeometry(0.78, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), capMat);
      top.position.y = 1.5;
      top.scale.set(1, 0.75, 1);
      const brim = new THREE.Mesh(g('brim', () => new THREE.CylinderGeometry(0.5, 0.5, 0.06, 20, 1, false, -Math.PI / 2, Math.PI)), capMat);
      brim.position.set(0, 1.52, 0.62);
      brim.scale.set(1, 1, 0.9);
      top.rotation.x = -0.15;
      group.add(top, brim);
      break;
    }
    case 'band': {
      const bandMat = m('bandMat', () => new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.6 }));
      const band = new THREE.Mesh(g('band', () => new THREE.TorusGeometry(0.93, 0.09, 8, 32)), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.45;
      const tail1 = new THREE.Mesh(g('tail', () => new THREE.BoxGeometry(0.1, 0.12, 0.5)), bandMat);
      tail1.position.set(0.12, 1.4, -1.1);
      tail1.rotation.set(0.4, 0.3, 0);
      const tail2 = tail1.clone();
      tail2.position.x = -0.12;
      tail2.rotation.set(0.6, -0.3, 0);
      group.add(band, tail1, tail2);
      break;
    }
    case 'bow': {
      const bowMat = m('bowMat', () => new THREE.MeshStandardMaterial({ color: 0xff3d8b, roughness: 0.5 }));
      for (const s of [-1, 1]) {
        const lobe = new THREE.Mesh(g('lobe', () => new THREE.ConeGeometry(0.22, 0.42, 4)), bowMat);
        lobe.rotation.z = (Math.PI / 2) * s;
        lobe.position.set(0.24 * s + 0.3, 1.92, 0.1);
        group.add(lobe);
      }
      const knot = new THREE.Mesh(g('knot', () => new THREE.SphereGeometry(0.11, 10, 8)), bowMat);
      knot.position.set(0.3, 1.92, 0.1);
      group.add(knot);
      break;
    }
    case 'leaf': {
      const leafMat = m('leafMat', () => new THREE.MeshStandardMaterial({ color: 0x3fbf4a, roughness: 0.5 }));
      const stem = new THREE.Mesh(g('stem', () => new THREE.CylinderGeometry(0.035, 0.035, 0.35, 6)), leafMat);
      stem.position.y = 2.1;
      group.add(stem);
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(g('leaf', () => new THREE.SphereGeometry(0.22, 12, 8)), leafMat);
        leaf.scale.set(1, 0.25, 0.55);
        leaf.position.set(0.2 * s, 2.28, 0);
        leaf.rotation.z = 0.5 * s;
        group.add(leaf);
      }
      break;
    }
    default:
      break;
  }
  parent.add(group);
  return group;
}

// ---------------- animals ----------------
// Each fighter is a little animal riding inside a glass ball. The ball rolls with
// the movement; the animal stays upright and turns to face where it is going.
// Everything is built from simple shapes in code (no downloads, tiny size).

export const ANIMALS = ['cat', 'fox', 'bunny', 'bear', 'panda', 'frog', 'penguin', 'pig', 'chick', 'robot'];

/** Bots carry only a colour + accessory: pick an animal from them, the same every time. */
export function animalFor(skin) {
  if (skin.animal && ANIMALS.includes(skin.animal)) return skin.animal;
  const h = ((skin.color >>> 0) * 2654435761 + (skin.acc || '').length * 97) >>> 0;
  return ANIMALS[(h >>> 7) % ANIMALS.length];
}

let envMap = null;
/** The renderer hands over its reflection map; glass made afterwards uses it. */
export function setBlobEnvironment(tex) {
  envMap = tex;
}

const tmpCol = new THREE.Color();
function shade(hex, l) {
  return tmpCol.set(hex).offsetHSL(0, 0, l).getHex();
}

function mesh(geoKey, make, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
  const o = new THREE.Mesh(g(geoKey, make), mat);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  return o;
}

const sphere = (k, r, w = 20, h = 14) => [k, () => new THREE.SphereGeometry(r, w, h)];

function buildAnimal(kind, skin, mat, shadows) {
  const a = new THREE.Group();
  const col = skin.color;
  const light = m(`light-${col}-${skin.metal || 0}`, () => new THREE.MeshStandardMaterial({ color: shade(col, 0.22), roughness: 0.55, metalness: (skin.metal || 0) * 0.5, envMap, envMapIntensity: 0.45 }));
  const white = m('aWhite', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }));
  const black = m('aBlack', () => new THREE.MeshStandardMaterial({ color: 0x15151f, roughness: 0.25 }));
  const pink = m('aPink', () => new THREE.MeshStandardMaterial({ color: 0xff8fb1, roughness: 0.6 }));
  const orange = m('aOrange', () => new THREE.MeshStandardMaterial({ color: 0xffa424, roughness: 0.45 }));
  const blush = m('blush', () => new THREE.MeshStandardMaterial({ color: 0xff7aa0, roughness: 0.8, transparent: true, opacity: 0.65 }));

  const HY = 1.2; // head centre
  const HR = kind === 'frog' ? 0.44 : 0.42;
  // body + feet
  const body = mesh(...sphere('aBody', 0.42, 24, 16), mat, 0, 0.6, 0, 1, 0.95, 0.9);
  const belly = mesh(...sphere('aBelly', 0.3, 18, 12), kind === 'penguin' || kind === 'panda' ? white : light, 0, 0.56, 0.2, 1, 1.05, 0.7);
  a.add(body, belly);
  const footMat = kind === 'penguin' || kind === 'chick' ? orange : kind === 'panda' ? black : mat;
  const feet = [];
  for (const s of [-1, 1]) {
    const foot = mesh(...sphere('aFoot', 0.14, 12, 8), footMat, 0.2 * s, 0.17, 0.08, 1, 0.65, 1.3);
    const arm = mesh(...sphere('aArm', 0.12, 12, 8), kind === 'panda' ? black : mat, 0.4 * s, 0.68, 0.06, 0.8, 1.3, 0.8);
    arm.rotation.z = 0.5 * s;
    a.add(foot, arm);
    feet.push(foot);
  }
  // head
  const head = new THREE.Group();
  head.position.y = HY;
  a.add(head);
  if (kind === 'robot') {
    head.add(mesh('aBox', () => new RoundedBoxGeometry(0.82, 0.68, 0.7, 4, 0.14), mat, 0, 0, 0));
    const screen = m('aScreen', () => new THREE.MeshStandardMaterial({ color: 0x0d1b2a, roughness: 0.2, metalness: 0.4 }));
    head.add(mesh('aScreenG', () => new RoundedBoxGeometry(0.62, 0.42, 0.05, 3, 0.06), screen, 0, 0.01, 0.35));
    const glow = m('aGlow', () => new THREE.MeshStandardMaterial({ color: 0x6ff7ff, emissive: 0x39e6ff, emissiveIntensity: 2.2 }));
    for (const s of [-1, 1]) head.add(mesh(...sphere('aLed', 0.07, 10, 8), glow, 0.14 * s, 0.03, 0.38, 1, 1.3, 0.4));
    head.add(mesh('aBolt', () => new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10).rotateZ(Math.PI / 2), light, 0.45, 0, 0));
    head.add(mesh('aBolt', null, light, -0.45, 0, 0));
    return finish();
  }
  head.add(mesh(...sphere('aHead', HR, 26, 18), mat, 0, 0, 0, kind === 'frog' ? 1.18 : 1.05, kind === 'frog' ? 0.82 : 0.95, 1));

  // eyes (big and cute)
  const eyeY = kind === 'frog' ? 0.3 : 0.06;
  const eyeX = kind === 'frog' ? 0.22 : 0.16;
  const eyeZ = kind === 'frog' ? 0.12 : HR * 0.86;
  const pupils = [];
  for (const s of [-1, 1]) {
    if (kind === 'frog') head.add(mesh(...sphere('aFrogLid', 0.15, 14, 10), mat, eyeX * s, eyeY - 0.02, eyeZ - 0.02));
    if (kind === 'panda') {
      const patch = mesh(...sphere('aPatch', 0.12, 12, 10), black, eyeX * s, eyeY - 0.01, eyeZ - 0.03, 0.9, 1.15, 0.5);
      patch.rotation.z = -0.5 * s;
      head.add(patch);
    }
    const ew = kind === 'frog' ? 0.11 : 0.085;
    head.add(mesh(...sphere(`aEyeW${ew}`, ew, 14, 10), white, eyeX * s, eyeY, eyeZ + 0.03, 1, 1.15, 0.6));
    const pupil = mesh(...sphere('aPupil', 0.06, 12, 10), black, eyeX * s, eyeY - 0.005, eyeZ + 0.075, 1, 1.2, 0.6);
    const shine = mesh(...sphere('aShine', 0.022, 8, 6), white, eyeX * s + 0.022, eyeY + 0.03, eyeZ + 0.11);
    head.add(pupil, shine);
    pupils.push(pupil);
    if (kind !== 'robot') head.add(mesh(...sphere('aCheek', 0.07, 10, 8), blush, 0.27 * s, -0.12, HR * 0.7, 1, 0.6, 0.4));
  }

  // ears, snouts, beaks
  switch (kind) {
    case 'cat':
    case 'fox': {
      const big = kind === 'fox' ? 1.25 : 1;
      for (const s of [-1, 1]) {
        const ear = mesh('aEar', () => new THREE.ConeGeometry(0.13, 0.28, 4), mat, 0.24 * s, 0.32, -0.02, big, big, 0.6);
        ear.rotation.z = -0.35 * s;
        const inner = mesh('aEar', null, kind === 'fox' ? black : pink, 0.235 * s, 0.31, 0.03, big * 0.55, big * 0.6, 0.35);
        inner.rotation.z = -0.35 * s;
        head.add(ear, inner);
      }
      if (kind === 'fox') {
        head.add(mesh('aSnout', () => new THREE.ConeGeometry(0.13, 0.3, 14).rotateX(Math.PI / 2), white, 0, -0.1, HR * 0.85, 1, 0.75, 1));
        head.add(mesh(...sphere('aNose', 0.045, 10, 8), black, 0, -0.08, HR * 0.85 + 0.15));
        const tail = mesh('aTail', () => new THREE.ConeGeometry(0.16, 0.6, 12).rotateX(-Math.PI / 2 - 0.6), mat, 0, 0.55, -0.48);
        a.add(tail, mesh(...sphere('aTailTip', 0.09, 10, 8), white, 0, 0.78, -0.72));
      } else {
        head.add(mesh(...sphere('aNose', 0.045, 10, 8), pink, 0, -0.05, HR * 0.95));
      }
      break;
    }
    case 'bunny':
      for (const s of [-1, 1]) {
        const ear = mesh('aLongEar', () => new THREE.CapsuleGeometry(0.075, 0.34, 6, 12), mat, 0.13 * s, 0.44, -0.04);
        ear.rotation.z = -0.18 * s;
        const inner = mesh('aLongEar', null, pink, 0.13 * s, 0.44, 0.0, 0.55, 0.85, 0.5);
        inner.rotation.z = -0.18 * s;
        head.add(ear, inner);
      }
      head.add(mesh(...sphere('aNose', 0.045, 10, 8), pink, 0, -0.06, HR * 0.95));
      break;
    case 'bear':
    case 'panda':
      for (const s of [-1, 1]) head.add(mesh(...sphere('aRoundEar', 0.12, 14, 10), kind === 'panda' ? black : mat, 0.28 * s, 0.3, -0.04, 1, 1, 0.6));
      head.add(mesh(...sphere('aMuzzle', 0.14, 14, 10), kind === 'panda' ? white : light, 0, -0.12, HR * 0.78, 1.2, 0.85, 0.8));
      head.add(mesh(...sphere('aNose', 0.045, 10, 8), black, 0, -0.07, HR * 0.78 + 0.11, 1.3, 0.9, 1));
      break;
    case 'pig':
      for (const s of [-1, 1]) {
        const ear = mesh('aEar', () => new THREE.ConeGeometry(0.13, 0.28, 4), mat, 0.25 * s, 0.3, 0.04, 1, 0.8, 0.6);
        ear.rotation.set(0.5, 0, -0.5 * s);
        head.add(ear);
      }
      head.add(mesh('aPigNose', () => new THREE.CylinderGeometry(0.12, 0.12, 0.1, 18).rotateX(Math.PI / 2), light, 0, -0.1, HR * 0.95, 1, 0.8, 1));
      for (const s of [-1, 1]) head.add(mesh(...sphere('aNostril', 0.025, 8, 6), black, 0.045 * s, -0.1, HR * 0.95 + 0.05));
      break;
    case 'penguin':
    case 'chick':
      head.add(mesh('aBeak', () => new THREE.ConeGeometry(0.08, 0.2, 10).rotateX(Math.PI / 2), orange, 0, -0.08, HR * 0.95, 1.2, 0.8, 1));
      if (kind === 'penguin') head.add(mesh(...sphere('aFace', 0.3, 18, 12), white, 0, -0.04, 0.18, 1, 0.9, 0.7));
      if (kind === 'chick') for (const k of [-1, 0, 1]) {
        const tuft = mesh(...sphere('aTuft', 0.07, 8, 6), mat, 0.06 * k, HR + 0.02, 0, 0.6, 1.4, 0.6);
        tuft.rotation.z = -0.4 * k;
        head.add(tuft);
      }
      break;
    case 'frog':
      head.add(mesh('aSmile', () => new THREE.TorusGeometry(0.13, 0.016, 6, 20, Math.PI), black, 0, -0.07, HR * 0.86, 1, 0.8, 1));
      head.children[head.children.length - 1].rotation.z = Math.PI;
      break;
    default:
      break;
  }
  return finish();

  function finish() {
    a.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    body.castShadow = shadows;
    return { group: a, head, feet };
  }
}

/**
 * @param {{color:number, acc?:string, metal?:number, rough?:number, emissive?:number, animal?:string}} skin
 */
export function createBlob(skin, { shadows = true } = {}) {
  const root = new THREE.Group();
  const squash = new THREE.Group(); // scales from the floor up (squash and size)
  root.add(squash);

  const mat = new THREE.MeshStandardMaterial({
    color: skin.color,
    roughness: skin.rough ?? 0.5,
    metalness: skin.metal ?? 0.05,
    emissive: skin.emissive ?? 0x000000,
    envMap,
    envMapIntensity: skin.metal ? 1.2 : 0.45,
  });

  // the rider
  const animal = new THREE.Group(); // turns to face the movement
  squash.add(animal);
  const kind = animalFor(skin);
  const built = buildAnimal(kind, skin, mat, shadows);
  built.group.position.y = 0.08;
  built.group.scale.setScalar(1.1);
  animal.add(built.group);
  const acc = addAccessory(built.head, skin.acc || 'none', skin);
  // the accessories were made for a head about twice this size, sitting at y 1.5
  acc.scale.setScalar(0.56);
  acc.position.y = skin.acc === 'halo' || skin.acc === 'antenna' ? -0.86 : -0.67; // keep tall ones inside the glass

  // the glass ball, with two coloured bands so you can see it roll
  const ball = new THREE.Group();
  ball.position.y = 1;
  squash.add(ball);
  const glass = new THREE.Mesh(
    g('glass', () => new THREE.SphereGeometry(1, 48, 32)),
    new THREE.MeshPhysicalMaterial({
      color: shade(skin.color, 0.3),
      metalness: 0,
      roughness: 0.04,
      transparent: true,
      opacity: 0.16,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMap,
      envMapIntensity: 1.6,
      depthWrite: false,
    }),
  );
  glass.renderOrder = 3;
  glass.castShadow = shadows;
  ball.add(glass);
  // a bright edge, strongest where the glass is seen side-on
  const rim = new THREE.Mesh(g('glassRim', () => new THREE.SphereGeometry(1.004, 40, 28)), rimMaterial(skin.color));
  rim.renderOrder = 4;
  ball.add(rim);
  const roll = new THREE.Group(); // turns as the ball rolls
  ball.add(roll);
  const bandMat = new THREE.MeshStandardMaterial({ color: skin.color, roughness: 0.3, metalness: Math.max(0.15, skin.metal || 0), emissive: skin.emissive ?? 0x000000, envMap, envMapIntensity: 0.8 });
  for (const r of [0, Math.PI / 2]) {
    const band = new THREE.Mesh(g('ballBand', () => new THREE.TorusGeometry(1.0, 0.05, 8, 56)), bandMat);
    band.rotation.y = r;
    roll.add(band);
  }
  const hub = new THREE.Mesh(g('ballHub', () => new THREE.SphereGeometry(0.075, 10, 8)), bandMat);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
    const h = hub.clone();
    h.position.set(x, y, z);
    roll.add(h);
  }

  return { root, squash, body: glass, mat, bandMat, glassMat: glass.material, rimMat: rim.material, animal, rider: built.group, feet: built.feet, roll, acc, kind };
}

function rimMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35) }, uPower: { value: 2.2 }, uAlpha: { value: 0.95 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uPower; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
      void main() { float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), uPower); gl_FragColor = vec4(uColor, f * uAlpha); }`,
    transparent: true,
    depthWrite: false,
  });
}

const rollAxis = new THREE.Vector3();
const rollQ = new THREE.Quaternion();
/** Rolls the ball's bands by the distance moved (world-space axis). */
export function rollBlob(blob, vx, vz, dt, radius) {
  const sp = Math.hypot(vx, vz);
  if (sp < 0.01) return;
  rollAxis.set(vz / sp, 0, -vx / sp);
  rollQ.setFromAxisAngle(rollAxis, (sp * dt) / Math.max(0.3, radius));
  blob.roll.quaternion.premultiply(rollQ);
}

export function disposeBlob(blob) {
  blob.mat.dispose();
  blob.bandMat.dispose();
  blob.glassMat.dispose();
  blob.rimMat.dispose();
  blob.root.traverse((o) => {
    if (o.isMesh && o.material && !Object.values(sharedMats).includes(o.material) && ![blob.mat, blob.bandMat, blob.glassMat, blob.rimMat].includes(o.material)) {
      o.material.dispose();
    }
  });
}
