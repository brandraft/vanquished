// His place: the hole, the pole that stands in it, the sword beside it, and the dead man who takes the pole out of his hands.
import * as THREE from 'three';
import { LAYOUT, type Actor, type Stage } from '../core/types.ts';
import { KING_POLE } from '../rig/clips/boss/kneel.ts';
import { clamp, smooth } from './sim/math.ts';
import { bearer } from '../world/collide.ts';
import type { StanceName } from '../rig/stances.ts';
export const HOLE = { x: .752, z: -.1504 };
export const HOME = { x: LAYOUT.boss.x, z: LAYOUT.boss.z, yaw: LAYOUT.boss.yaw };
const WEST = Math.atan2(LAYOUT.sunDir[0], LAYOUT.sunDir[2]), U = 1.88, s = Math.sin(WEST), c = Math.cos(WEST);
/** the last time he turns to the sun: so that the pole of `kneelKing` stands in the same hole */
export const LAST = { x: HOLE.x - (KING_POLE[0] * c + KING_POLE[2] * s) * U, z: HOLE.z - (-KING_POLE[0] * s + KING_POLE[2] * c) * U, yaw: WEST };
/** origin of the weapon above the ground, and which way it falls when nobody holds it: to the right of whoever comes to catch it */
const UP = 1.162, FALL = { x: c * -.924 + s * .383, z: -s * -.924 + c * .383, most: 14 * Math.PI / 180 };
interface Bearer { root: THREE.Object3D; place(x: number, z: number, yaw?: number): void; setPole(angle: number, dx: number, dz: number): void; show(f: number): void; hand1(f: number): void; hand2(f: number): void; kneel?(f: number): void; update(dt: number): void }
interface Hole { place(x: number, z: number): void; open(f: number): void; fill(f: number): void; update(dt: number, time: number): void }
const parts = import.meta.glob(['../render/legionary.ts', '../render/hole.ts'], { eager: true }) as Record<string, any>;
const LIMBS = ['hips', 'chest', 'head', 'handL', 'handR', 'forearmL', 'forearmR', 'shinL', 'shinR', 'footL', 'footR'] as const;
export class Post {
  private man: Bearer | null = null; private pit: Hole | null = null; private sword = new THREE.Group(); private boss: Actor; private pole: THREE.Object3D; private blade: THREE.Object3D;
  /** how much of him is there */ private seen = 0; private h1 = 0; private h2 = 0; private shown = 0; private lean = -1; private open = 0; private full = 0; private armed = false;
  readonly carry: StanceName;
  private q = new THREE.Quaternion(); private yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); private ax = new THREE.Vector3(); private p = new THREE.Vector3(); private inv = new THREE.Matrix4(); private m = new THREE.Matrix4(); private one = new THREE.Vector3(1, 1, 1);
  constructor(stage: Stage, boss: Actor, player: Actor) {
    this.boss = boss; this.pole = boss.weaponObject('standard'); this.blade = boss.weaponObject('bossSword'); void player;
    this.man = parts['../render/legionary.ts']?.createBearer?.(stage) ?? null; this.man?.place(HOLE.x, HOLE.z, 0);
    this.pit = parts['../render/hole.ts']?.createHole?.(stage) ?? null; this.pit?.place(HOLE.x, HOLE.z);
    this.carry = 'banner';
    // another man's sword: it has stood there since before the title
    const tip = new THREE.Vector3(.10, -1, -.16).normalize(), edge = new THREE.Vector3(1, .10, 0), flat = new THREE.Vector3().crossVectors(tip, edge).normalize(); edge.crossVectors(flat, tip);
    this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(flat, tip, edge)); this.sword.position.set(-.3854, 1.8048, -.9588); this.sword.name = 'waiting-sword';
    for (const o of this.blade.children) { const k = o.clone(), from: THREE.Mesh[] = [], to: THREE.Mesh[] = []; o.traverse(n => { if ((n as THREE.Mesh).isMesh) from.push(n as THREE.Mesh); }); k.traverse(n => { if ((n as THREE.Mesh).isMesh) to.push(n as THREE.Mesh); }); to.forEach((n, i) => { n.customDepthMaterial = from[i].customDepthMaterial; }); this.sword.add(k); }
    stage.scene.add(this.sword);
  }
  reset() { this.step(0); this.seen = this.h1 = this.h2 = this.shown = 0; this.lean = -1; this.open = this.full = this.down = 0; this.armed = false; }
  /** he will be needed: he stands in the dark beside the pole */
  wait() { this.lean = -1; }
  /** there = how much of him can be seen, a and b = his two hands on the wood */
  take(there: number, a: number, b: number, off = 0) { this.seen = there; this.h1 = a; this.h2 = b; this.step(off); this.near = false; this.gap = 9; /* while he is given the pole the giant is meant to be close */ }
  /** metres he still has to go to the pole: he comes out of the side of the picture, and his weight drops with each foot */
  private off = 0;
  private step(off: number) { if (off === this.off) return; this.off = off; this.man?.place(HOLE.x + off * .95, HOLE.z - off * .3, 0); if (this.man) this.man.root.position.y = -.035 * Math.abs(Math.sin(off * Math.PI / .62)); }
  /** the fight is over: nothing makes him fade any more */
  stay() { this.step(0); this.seen = this.h1 = this.h2 = 1; }
  /** seconds since the captain has gone. His hands open, he goes too, and the pole starts to fall. Slower and slower: nobody lets it lie */
  letGo(t: number) { this.h2 = 1 - clamp((t - .5) / .8, 0, 1); this.h1 = 1 - clamp((t - 1) / .9, 0, 1); this.seen = 1 - smooth(1.2, 4.8, t); const f = Math.max(0, t - 1.7); this.lean = FALL.most * (1 - Math.exp(-.16 * f * f)); }
  /** he runs: by the time he is there (1) it has come all the way down */
  hurry(k: number) { this.lean += (FALL.most - this.lean) * smooth(0, 1, k); }
  taken() { this.lean = -1; this.seen = this.h1 = this.h2 = 0; }
  /** t = seconds since the spike came out of the mud */
  close(t: number) { this.open = clamp((t - .07) / .1, 0, 1); this.full = smooth(15.3, 20.3, t); }
  /** after the bodies have been posed */
  present(dt: number, time: number, state: string, B: { x: number; z: number; alive: boolean }, P: { x: number; z: number }, sunk = false) {
    if (this.blade.visible) this.armed = true; this.down = clamp(this.down + (sunk ? dt / 1.8 : -dt / 1.3), 0, 1); this.sword.position.y = 1.8048 - 2.1 * smooth(0, 1, this.down); this.sword.visible = !this.armed && !this.blade.visible && this.down < 1; if (state === 'won' || state === 'taking' || state === 'holding') this.blade.visible = false;
    if (this.lean >= 0) this.tilt();
    const man = this.man; if (man) {
      // solid for the player from the first moment (world/collide.ts); before the giant he goes to ash and gathers again behind him
      let want = this.seen, fall = 2.2; if (want && state === 'fight') { // measured from his limbs, and from where they will be in a tenth of a second
        let d = 9; for (const b of LIMBS) { this.boss.bone(b, this.limb); const p = this.limb.p; if (p[1] < 2.1) d = Math.min(d, Math.hypot(p[0] - bearer.x, p[2] - bearer.z)); }
        const v = dt > 0 && this.gap < 9 ? clamp((d - this.gap) / dt, -5, 0) : 0; this.gap = d; if (!this.near) this.near = d > .75; if (this.near) { want *= +(d + v * .11 > (this.shown > .5 ? .42 : .7)); fall = 7; if (this.shown < .5 && Math.hypot(P.x - bearer.x, P.z - bearer.z) < .8) want = 0; } } else { this.near = false; this.gap = 9; }
      this.shown += clamp(want - this.shown, -dt * fall, dt * 1.1); if (want === 0 && state !== 'won' && state !== 'fight') this.shown = 0;
      man.show(this.shown); if (this.shown > 0) { man.hand1(this.h1); man.hand2(this.h2); this.ax.set(0, 1, 0).applyQuaternion(this.pole.getWorldQuaternion(this.q)); const r = Math.hypot(this.ax.x, this.ax.z); man.setPole(Math.atan2(r, this.ax.y), r > 1e-4 ? this.ax.x / r : 1, r > 1e-4 ? this.ax.z / r : 0); }
      man.update(dt); }
    if (this.pit) { this.pit.open(this.open); this.pit.fill(this.full); this.pit.update(dt, time); }
  }
  /** is he somebody one can walk into */ get solid() { return this.shown > .5; }
  private near = false; private gap = 9; private limb = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number] }; private down = 0;
  private tilt() { const o = this.pole, r = this.boss.root; if (o.parent !== r) return; this.ax.set(FALL.z, 0, -FALL.x).normalize(); this.q.setFromAxisAngle(this.ax, this.lean); this.p.set(0, UP, 0).applyQuaternion(this.q); this.p.x += HOLE.x; this.p.z += HOLE.z; this.q.multiply(this.yaw);
    r.updateWorldMatrix(true, false); this.m.compose(this.p, this.q, this.one); this.inv.copy(r.matrixWorld).invert(); this.m.premultiply(this.inv); this.m.decompose(o.position, o.quaternion, o.scale); }
}
