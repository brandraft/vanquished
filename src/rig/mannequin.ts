// Grey armoured stand-in body and weapons, one tapered piece per bone. For judging motion only.
import * as THREE from 'three';
import type { RigActor } from './actor.ts';
import { BOSS_SKELETON, PLAYER_SKELETON, WEAPONS, type WeaponId } from './skeleton.ts';

export function addMannequin(a: RigActor, tint = a.kind === 'boss' ? 0x77706a : 0x8b939c) {
  const def = a.kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON, u = a.kind === 'boss' ? 1.88 : 1, R = Object.fromEntries(def.bones.map(b => [b.name, new THREE.Vector3(...b.rest)]));
  const mat = (c: number, r = 0.55, m = 0.25) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, flatShading: true });
  const body = mat(tint), dark = mat(0x3b3f45, 0.8, 0), left = mat(0x5f7fa6), right = mat(0xa8694f), face = mat(0xe8d9a0, 0.5, 0);
  const add = (bone: string, g: THREE.BufferGeometry, m: THREE.Material, pos?: THREE.Vector3, q?: THREE.Quaternion) => { const o = new THREE.Mesh(g, m); if (pos) o.position.copy(pos); if (q) o.quaternion.copy(q); o.castShadow = o.receiveShadow = true; a.bones[def.bones.findIndex(b => b.name === bone)].add(o); return o; };
  const taper = (from: string, to: THREE.Vector3, r0: number, r1: number, depth: number, m: THREE.Material, over = 0) => {
    const d = to.clone().sub(R[from]), l = d.length(), g = new THREE.CylinderGeometry(r1 * u, r0 * u, l + over * u, 8, 1); g.scale(1, 1, depth);
    add(from, g, m, d.clone().multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); };
  const box = (bone: string, x: number, y: number, z: number, m: THREE.Material, px = 0, py = 0, pz = 0, top = 1) => { const g = new THREE.BoxGeometry(x * u, y * u, z * u), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * top); p.setZ(i, p.getZ(i) * (1 + (top - 1) * 0.5)); } g.computeVertexNormals(); add(bone, g, m, new THREE.Vector3(px * u, py * u, pz * u)); };
  box('hips', 0.27, 0.17, 0.19, dark, 0, -0.01, 0, 0.9); box('spine1', 0.24, 0.15, 0.17, dark, 0, 0.06, 0); box('spine2', 0.26, 0.15, 0.19, body, 0, 0.06, 0.005, 1.12);
  box('chest', 0.31, 0.19, 0.22, body, 0, 0.065, 0.015, 1.12); box('chest', 0.03, 0.14, 0.03, face, 0, 0.06, 0.135); taper('neck', R.head, 0.055, 0.05, 1, dark, 0.03);
  box('head', 0.165, 0.22, 0.20, body, 0, 0.09, 0.012, 0.82); box('head', 0.13, 0.02, 0.03, face, 0, 0.095, 0.115); box('head', 0.02, 0.10, 0.04, face, 0, 0.05, 0.115);
  for (const s of ['L', 'R']) {
    const k = s === 'L' ? 1 : -1, m = s === 'L' ? left : right, tip = (b: string, e: string) => R[e];
    add('upperArm' + s, new THREE.SphereGeometry(0.078 * u, 8, 6), m, new THREE.Vector3(0.012 * k * u, 0.012 * u, 0)); taper('upperArm' + s, tip('', 'forearm' + s), 0.054, 0.043, 1, body, 0.02);
    add('forearm' + s, new THREE.SphereGeometry(0.05 * u, 7, 5), dark); taper('forearm' + s, tip('', 'hand' + s), 0.05, 0.036, 0.85, m, 0.01);
    const d = R['fingersA' + s].clone().sub(R['hand' + s]), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const bx = (b: string, w: number, ln: number, th: number, mm: THREE.Material) => add(b, new THREE.BoxGeometry(th * u, ln, w * u), mm, d.clone().normalize().multiplyScalar(ln / 2), q);
    bx('hand' + s, 0.085, l, 0.032, dark); bx('fingersA' + s, 0.08, l * 0.5, 0.026, dark); bx('fingersB' + s, 0.075, l * 0.5, 0.022, dark); bx('thumb' + s, 0.024, l * 0.75, 0.026, face);
    taper('thigh' + s, R['shin' + s], 0.088, 0.058, 1, body, 0.02); add('shin' + s, new THREE.SphereGeometry(0.063 * u, 8, 6), m); taper('shin' + s, R['foot' + s], 0.06, 0.042, 1, m, 0.02);
    const fx = R['toe' + s].x - R['foot' + s].x; box('foot' + s, 0.085, 0.075, 0.23, dark, fx / u / 2, -0.045, 0.04, 0.7); box('toe' + s, 0.08, 0.04, 0.085, face, 0, -0.005, 0.03, 0.8);
  }
}
export function addWeaponStandins(a: RigActor) {
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9d0d6, roughness: 0.3, metalness: 0.7, flatShading: true }), wood = new THREE.MeshStandardMaterial({ color: 0x5b4634, roughness: 0.9 }), edgeM = new THREE.MeshBasicMaterial({ color: 0xff7a3c }), red = new THREE.MeshStandardMaterial({ color: 0x8a2a1e, roughness: 0.9, side: THREE.DoubleSide });
  const m = (w: WeaponId, g: THREE.BufferGeometry, mm: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, mm); o.position.set(x, y, z); o.castShadow = true; a.weaponObject(w).add(o); return o; };
  const blade = (w: WeaponId, wd: number, th: number, guard: number, curve = 0) => { const d = WEAPONS[w], s = w.startsWith('blade') ? 0.09 : d.id === 'bossSword' ? 0.35 : 0.1, n = 8, L = d.tip - s;
    for (let i = 0; i < n; i++) { const y = s + L * (i + 0.5) / n, z = -curve * ((i + 0.5) / n) ** 2, taper = i === n - 1 ? 0.55 : 1 - 0.25 * i / n; m(w, new THREE.BoxGeometry(th, L / n + 0.002, wd * taper), steel, 0, y, z); m(w, new THREE.BoxGeometry(th * 0.6, L / n, wd * 0.12), edgeM, 0, y, z + wd * taper / 2); }
    m(w, new THREE.CylinderGeometry(th * 1.3, th * 1.3, s - d.pommel, 6), wood, 0, (s + d.pommel) / 2, 0); if (guard) m(w, new THREE.BoxGeometry(th * 1.6, th * 1.6, guard), steel, 0, s, 0); m(w, new THREE.SphereGeometry(th * 1.9, 6, 5), steel, 0, d.pommel, 0); };
  if (a.kind === 'player') {
    blade('sword', 0.05, 0.012, 0.18); blade('greatsword', 0.09, 0.02, 0.30); blade('bladeR', 0.045, 0.011, 0.06, 0.10); blade('bladeL', 0.045, 0.011, 0.06, 0.10);
    const sh = m('shield', new THREE.CylinderGeometry(0.29, 0.29, 0.025, 20), wood, 0.10, 0, 0.055); sh.rotation.x = Math.PI / 2; m('shield', new THREE.SphereGeometry(0.075, 10, 6), steel, 0.10, 0, 0.07);
    m('flask', new THREE.SphereGeometry(0.045, 8, 6), red, 0, 0, 0); m('flask', new THREE.CylinderGeometry(0.014, 0.02, 0.07, 6), steel, 0, 0.065, 0);
  } else blade('bossSword', 0.17, 0.035, 0.55);
  const s = WEAPONS.standard; m('standard', new THREE.CylinderGeometry(0.032, 0.036, 2.9 - s.pommel, 8), wood, 0, (2.9 + s.pommel) / 2, 0); m('standard', new THREE.ConeGeometry(0.09, 0.45, 4), steel, 0, 3.02, 0).scale.x = 0.35; m('standard', new THREE.BoxGeometry(1.5, 0.05, 0.05), wood, 0, 2.55, 0); m('standard', new THREE.ConeGeometry(0.04, 0.22, 6), steel, 0, s.pommel + 0.05, 0).rotation.x = Math.PI;
  m('standard', new THREE.PlaneGeometry(1.4, 1.5, 6, 6), red, 0, 1.78, 0.04);
}
