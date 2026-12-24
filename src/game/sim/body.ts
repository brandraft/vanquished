import type { Actor, Cue, Vec3 } from '../../core/types.ts';
import type { Move } from '../../core/moves.ts';
import { rootAt, clamp, wrap, DT, DEG } from './math.ts';
export interface Run { name: string; clip: string; m: Move; f: number; t: number; pt: number; dir: number; scale: number; done: number; charge: number; chargeK: number; tag: string }
const R: [number, number] = [0, 0], Q: [number, number] = [0, 0];
/** common part of both fighters: a move clock in whole 60 Hz steps, root motion, cues, hit-stop */
export class Body {
  actor: Actor; x = 0; z = 0; yaw = 0; run: Run | null = null; stop = 0; /** yaw speed, rad/s */ w = 0; vx = 0; vz = 0; emit: (c: Cue) => void; who: 'player' | 'boss';
  /** the struck body gives for two steps before both are held: [steps to go, length of the hold] */ later = 0; laterN = 0;
  hold2(n: number) { if (this.stop > 0) this.stop = Math.max(this.stop, n); else { this.later = 3; this.laterN = Math.max(this.laterN, n); } }
  /** once per step, before anything else */ settleHold() { if (this.later > 0 && --this.later === 0) { this.stop = Math.max(this.stop, this.laterN); this.laterN = 0; } }
  serial = 0; // increments with each started move
  constructor(actor: Actor, who: 'player' | 'boss', emit: (c: Cue) => void) { this.actor = actor; this.who = who; this.emit = emit; }
  begin(name: string, clip: string, m: Move, tag = '', fade?: number) {
    this.run = { name, clip, m, f: 0, t: 0, pt: 0, dir: this.yaw, scale: 1, done: 0, charge: 0, chargeK: 0, tag }; this.serial++;
    this.actor.play(clip, fade === undefined ? undefined : { fade }); return this.run; }
  end(fade = 0.18) { if (this.run) { this.run = null; this.actor.stop(fade); } }
  cue(id: string, y = 1, power?: number, fwd = 0) { this.emit({ id, pos: [this.x + Math.sin(this.yaw) * fwd, y, this.z + Math.cos(this.yaw) * fwd], dir: [Math.sin(this.yaw), 0, Math.cos(this.yaw)], power, actor: this.who }); }
  /** advance the move clock one step; returns false while frozen */
  advance(hold: boolean, fwdLimit = Infinity): boolean {
    const r = this.run; if (this.stop > 0) return false; if (!r) return true;
    const c = r.m.charge; if (c && hold && r.t >= c.hold - 1e-6 && r.charge < c.max * 60 && r.chargeK >= 0 && r.done === 0 && r.t < c.hold + 0.02) { r.charge++; r.chargeK = r.charge / (c.max * 60); return false; }
    r.pt = r.t; r.f++; r.t = r.f / 60;
    if (r.m.root) { rootAt(r.m, r.pt, R); rootAt(r.m, r.t, Q); let f = Q[0] - R[0]; const l = Q[1] - R[1]; if (f > 0) f = Math.min(f * r.scale, Math.max(0, fwdLimit));
      const s = Math.sin(r.dir), k = Math.cos(r.dir); this.x += s * f + k * l; this.z += k * f - s * l; }
    if (r.m.cues) for (const [t, id] of r.m.cues) if (t > r.pt && t <= r.t) this.cue(id, cueY(id, this.who));
    if (r.m.loop && r.t >= r.m.dur - 1e-6) { r.f = 0; r.t = r.pt = 0; }
    return true; }
  /** turn like a body with mass: `max` deg/s, reached with `acc` deg/s², easing out as the goal comes up (gain k) */
  steer(goal: number | null, max: number, acc: number, k: number) { const err = goal === null ? 0 : wrap(goal - this.yaw), m = max * DEG, want = clamp(err * k, -m, m); this.w += clamp(want - this.w, -acc * DEG * DT, acc * DEG * DT); let d = this.w * DT; if (goal !== null && Math.abs(d) > Math.abs(err) && d * err > 0) { d = err; this.w = err / DT; } this.yaw = wrap(this.yaw + d); }
  /** blows and grips that turn him: the rest of the way in about `t` seconds, eased */
  spin: { from: number; by: number; t: number; dur: number } | null = null;
  swing(goal: number, dur: number) { this.spin = { from: this.yaw, by: wrap(goal - this.yaw), t: 0, dur }; }
  spinStep() { const s = this.spin; if (!s) return false; s.t += DT; const q = clamp(s.t / s.dur, 0, 1); this.yaw = wrap(s.from + s.by * q * q * (3 - 2 * q)); this.w = 0; if (q >= 1) this.spin = null; return true; }
  sync(freeze: boolean) { const a = this.actor; a.x = this.x; a.z = this.z; a.yaw = this.yaw; a.freeze = freeze; }
}
const LOW = /slam|stomp|ground|step|splash|roll|bodyfall|shock|knee|plant|drag|motes/;
const cueY = (id: string, who: string) => LOW.test(id) ? 0.05 : who === 'boss' ? 2.4 : 1.2;
export const inWin = (t: number, w?: [number, number]) => !!w && t >= w[0] - 1e-6 && t < w[1] - 1e-6;
export type V = Vec3;
