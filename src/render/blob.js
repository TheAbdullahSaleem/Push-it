import * as THREE from 'three';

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

/**
 * @param {{color:number, acc?:string, metal?:number, rough?:number, emissive?:number}} skin
 */
export function createBlob(skin, { shadows = true } = {}) {
  const root = new THREE.Group();
  const squash = new THREE.Group();
  root.add(squash);

  const mat = new THREE.MeshStandardMaterial({
    color: skin.color,
    roughness: skin.rough ?? 0.32,
    metalness: skin.metal ?? 0.05,
    emissive: skin.emissive ?? 0x000000,
    transparent: false,
  });
  const body = new THREE.Mesh(g('body', () => new THREE.SphereGeometry(1, 32, 22)), mat);
  body.position.y = 1;
  body.castShadow = shadows;
  squash.add(body);

  const face = new THREE.Group();
  squash.add(face);
  const white = m('eyeWhite', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 }));
  const black = m('pupil', () => new THREE.MeshStandardMaterial({ color: 0x15151f, roughness: 0.2 }));
  const blush = m('blush', () => new THREE.MeshStandardMaterial({ color: 0xff7aa0, roughness: 0.8, transparent: true, opacity: 0.6 }));
  const pupils = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(g('eye', () => new THREE.SphereGeometry(0.27, 16, 12)), white);
    eye.position.set(0.34 * s, 1.3, 0.8);
    eye.scale.set(1, 1.15, 0.7);
    const pupil = new THREE.Mesh(g('pupilG', () => new THREE.SphereGeometry(0.14, 12, 10)), black);
    pupil.position.set(0.35 * s, 1.3, 0.99);
    pupil.scale.set(1, 1.1, 0.6);
    const cheek = new THREE.Mesh(g('cheek', () => new THREE.SphereGeometry(0.13, 10, 8)), blush);
    cheek.position.set(0.6 * s, 1.0, 0.72);
    cheek.scale.set(1, 0.6, 0.35);
    face.add(eye, pupil, cheek);
    pupils.push(pupil);
  }
  const acc = addAccessory(squash, skin.acc || 'none', skin);

  return { root, squash, body, mat, face, pupils, acc };
}

export function disposeBlob(blob) {
  blob.mat.dispose();
  blob.root.traverse((o) => {
    if (o.isMesh && o.material && !Object.values(sharedMats).includes(o.material) && o.material !== blob.mat) {
      o.material.dispose();
    }
  });
}
