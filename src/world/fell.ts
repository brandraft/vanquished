// A giant's pole does not pass through a row of planted shafts. What it meets at the edge of his ground is thrown over, its foot levers the mud
// open, and it lies there until the fight begins again. The near, the middle and the far copy of a shaft are three records that move as one.
import * as THREE from 'three';
import type { Flock } from './flock.ts';

/** the pole never reaches further than this from the middle of the arena */
const REACH = 29.5, SETTLE = 1.9;
interface Shaft { f: Flock; m: Float32Array; was: Float32Array; x: number; z: number; ux: number; uz: number; top: number; seed: number; t: number; axis: THREE.Vector3; angle: number }
/** where it stands is its name */ const key = (x: number, z: number) => Math.round(x * 1000) + ',' + Math.round(z * 1000);
/** how high each planted shaft reaches, for those within the pole's reach */
export function tops(lists: THREE.Matrix4[][], len: (k: number) => number) { const t = new Map<string, number>(); lists.forEach((l, k) => { for (const { elements: e } of l) if (Math.hypot(e[12], e[14]) < REACH + 0.1) t.set(key(e[12], e[14]), e[13] + e[5] * len(k)); }); return t; }
const R = new THREE.Matrix4(), v = new THREE.Vector3(), u0 = new THREE.Vector3(), u1 = new THREE.Vector3();
/** share of the way down, t seconds after the blow: thrown, then falling, then two small rebounds off the water */
const way = (t: number) => { const T = 0.52, a = t / T; return a < 1 ? 0.55 * a + 0.45 * a * a : 1 - 0.055 * Math.abs(Math.sin((t - T) * 11)) * Math.exp(-(t - T) * 4.2); };
export class Fell {
  private all: Shaft[] = []; private live = 0;
  constructor(flocks: Flock[], tops: Map<string, number>) {
    for (const f of flocks) for (let i = 0; i < f.size; i++) { const m = f.at(i), x = m[12], z = m[14]; if (Math.hypot(x, z) > REACH) continue; const l = Math.hypot(m[4], m[5], m[6]) || 1, uy = m[5] / l, top = tops.get(key(x, z)); if (uy < 0.45 || top === undefined) continue; // it lies already
      this.all.push({ f, m, was: m.slice(), x, z, ux: m[4] / l / uy, uz: m[6] / l / uy, top, seed: ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1, t: -1, axis: new THREE.Vector3(), angle: 0 }); }
  }
  get count() { return this.all.length; }
  get down() { let n = 0; for (const s of this.all) if (s.t >= 0) n++; return n; }
  /** the wood goes from a to b at height h towards dir */
  strike(ax: number, az: number, bx: number, bz: number, r: number, h: number, dir: number, time: number) {
    const lx = bx - ax, lz = bz - az, l2 = lx * lx + lz * lz + 1e-6; if (Math.max(ax * ax + az * az, bx * bx + bz * bz) < 400) return;
    for (const s of this.all) { if (s.t >= 0 || s.top < h + 0.25) continue; const x = s.x + s.ux * h - ax, z = s.z + s.uz * h - az, t = Math.max(0, Math.min(1, (x * lx + z * lz) / l2)); if (Math.hypot(x - lx * t, z - lz * t) > r + 0.05) continue;
      const to = dir + (s.seed - 0.5) * 0.9, lean = 1.02 + 0.42 * ((s.seed * 7.3) % 1) - Math.max(0, h - 1.4) * 0.12; u0.set(s.was[4], s.was[5], s.was[6]).normalize(); u1.set(Math.cos(to) * Math.sin(lean), Math.cos(lean), Math.sin(to) * Math.sin(lean)); s.axis.crossVectors(u0, u1); if (s.axis.lengthSq() < 1e-5) continue; s.axis.normalize(); s.angle = Math.acos(Math.max(-1, Math.min(1, u0.dot(u1)))); s.t = time; this.live = time + SETTLE; }
  }
  update(time: number) {
    if (this.live <= 0) return; const last = time > this.live; if (last) this.live = 0;
    for (const s of this.all) { if (s.t < 0 || time - s.t > SETTLE + 0.5) continue; const w = s.was, m = s.m, k = (0.05 - w[13]) / (w[5] || 1), px = w[12] + w[4] * k, pz = w[14] + w[6] * k; R.makeRotationAxis(s.axis, s.angle * (last ? 1 : way(Math.max(0, time - s.t))));
      for (let c = 0; c < 12; c += 4) { v.set(w[c], w[c + 1], w[c + 2]).applyMatrix4(R); m[c] = v.x; m[c + 1] = v.y; m[c + 2] = v.z; } v.set(w[12] - px, w[13] - 0.05, w[14] - pz).applyMatrix4(R); m[12] = v.x + px; m[13] = v.y + 0.05; m[14] = v.z + pz; s.f.stale(); }
  }
  regrow() { for (const s of this.all) if (s.t >= 0) { s.m.set(s.was); s.t = -1; s.f.stale(); } this.live = 0; }
}
