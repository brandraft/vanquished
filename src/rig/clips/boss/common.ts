// The parts of him that are not a fight: the vigil, the salute, the hand torn free, the knee that never touches, and the one time it does.
import { broken, recoil, stricken } from './performance.ts';
import type { ClipBook, ClipDef } from '../../clip.ts';
import { C, fixQuat, type Key } from '../../pose.ts';
import { smooth } from '../../math.ts';
import type { V3 } from '../../skeleton.ts';
import { BOSS_COMMON } from '../../../core/moves.ts';
import { STANCES } from '../../stances.ts';
import { at, chop, cut, dir, whirl } from './util.ts';
const { footL: _l, footR: _r, ...P1_IDLE } = STANCES.p1.idle, { footL: _l2, footR: _r2, ...P2_IDLE } = STANCES.p2.idle; void _l; void _r; void _l2; void _r2;

import { hear, vigil, VF, VIGIL, POLE, SUNK, slid } from './hear.ts';

// ── intro ── he turns to his right, past the standard, so it ends at his left hand
const TURN: [number, number][] = [[0, 0], [0.59, 0], [1.0, -40], [1.48, -112], [1.93, -168], [2.17, -180], [5.6, -180]];
const G = { L: [0.14, 0.19, 10] as V3, R: [-0.15, -0.17, -36] as V3 };
const steps = whirl(BOSS_COMMON.intro, TURN,
  [[-1, 1.04, VF.L], [1.44, 2.22, [0.07, -0.16, 4]], [2.51, 3.76, [0.21, -0.14, 34]], [4.0, 4.82, [0.075, 0.02, 9], 0.05], [5.15, 6.1, G.L, 0.07]],
  [[-1, 0.59, VF.R], [1.0, 1.48, [-0.043, 0.012, -24]], [1.89, 3.95, [-0.17, -0.20, -26]], [4.27, 5.12, [-0.08, 0.0, -12], 0.142], [5.47, 6.1, G.R, 0.05]], VF, 1 / 60);
// Let the heel roll through lift and landing without a break in speed.
const introFeet = steps.map(([t, key], i): [number, Key] => {
  const pose = { ...key };
  for (const side of ['footL', 'footR'] as const) {
    const f = pose[side] = [...key[side]!];
    f[2] = f[4] = 0;
    for (let j = -5; j <= 5; j++) {
      const p = steps[Math.max(0, Math.min(steps.length - 1, i+j))][1][side]!;
      f[2] += p[2] * (6 - Math.abs(j)) / 36;
      f[4] += p[4] * (6 - Math.abs(j)) / 36;
    }
  }
  if (t > 0 && t <= 3.27) {
    const turn = -key.turn!, pole = at(turn,POLE[0],0,POLE[1]);
    const slide = .17 + .30*smooth(.39,1.44,t) - .29*smooth(2.51,3,t);
    Object.assign(pose, slid(slide,[pole[0],pole[2]]), { tip: [0,1,0], edge: at(turn,0,0,1) });
  }
  return [t,pose];
});
// Weight transfers, in seconds about a centre, along the supporting sole.
const transfer = (t: number, centre: number, span: number) => smooth(0,span,span-Math.abs(t-centre));
const intro: ClipDef = { stance: 'p1', from: false, start: VF, solveWeight: t => smooth(0,.46,t),
  follow(t, p) {
    // The open left hand passes outside the hip on the turn.
    p[C.off] += .282 * smooth(0,.46,t) * (1 - smooth(2.49,2.97,t));
    // A fist against the cuirass on the salute.
    p[C.off+2] += .021 * smooth(4.02,4.25,t) * (1-smooth(4.67,5.01,t));
    // Get the weight across the turning foot before lifting the other one.
    p[C.hips+2] += .029 * smooth(.77,1.19,t) * (1-smooth(1.22,1.68,t));
    p[C.hips] += .006*transfer(t,1.667,.19);
    p[C.hips+2] += .006*transfer(t,2.45,.245) + .017*transfer(t,3.45,.29) - .003*transfer(t,3.77,.19);
    // Keep the yard to the right of the crown during the salute.
    p[C.main] -= .16 * smooth(3.61,4.18,t)*(1-smooth(4.78,5.51,t));
    // The glove spirals round a stationary post. The spike must lift
    // clear of its socket before the yard can swing across his face.
    const w = 1-smooth(3.53,3.83,t);
    if (!w) return;
    const r = -p[C.turn], c = Math.cos(r), s = Math.sin(r);
    const lift = smooth(3.236,3.83,t), across = smooth(3.32,3.95,t);
    p[C.mainRoot] += w*(1-p[C.mainRoot]);
    const clear = smooth(3.29,3.5,t) * (1-smooth(3.5,3.73,t));
    p[C.main] += w*(POLE[0]*c+POLE[1]*s-.48*across+.044*clear-p[C.main]);
    p[C.main+1] += w*(SUNK+p[C.slide]+.77*lift-p[C.main+1]);
    p[C.main+2] += w*(POLE[1]*c-POLE[0]*s+.581*across-p[C.main+2]);
    const j = C.mainQ, y = Math.sin(.5*r), a = Math.cos(.5*r);
    const angle = 1-smooth(3.33,3.6,t), k = p[j+1]*y+p[j+3]*a < 0 ? -angle : angle;
    for (let n=j; n<j+4; n++) p[n] *= 1-angle;
    p[j+1] += k*y; p[j+3] += k*a;
    fixQuat(p,j);
  },
  lead: { hips: 0, torso: 0, head: 0 }, keys: [
  [0, VIGIL],
  [.30, { head: [-22,11,0], torso: [-15,9,6], elbowR: -14 }],
  [.48, { hips: [-.025,-.018,0], hipsR: [0,1,-2], torso: [-17,3,2], head: [-44,7,-4], shrugL: -4 }],
  [0.84, { hips: [0.01, -0.02, 0], hipsR: [-8, 1, 1], torso: [-34, 4, 2], head: [-68, 8, -3] }],
  [1.48, { hips: [0.07, -0.04, -0.08], hipsR: [-6, 6, -1], torso: [-12, 16, 0], head: [-50, 9, 0], off: [0.21, -0.63, -0.02], elbowR: 0, elbowL: 0 }],
  [2.03, { hips: [0.07, -0.03, -0.17], hipsR: [0, 5, 0], torso: [10, 15, 0], head: [2, 9, 0], look: 0 }],
  [2.41, { hips: [0.06, -0.02, -0.19], hipsR: [2, 4, 0], torso: [15, 13, -1], head: [0, 7, 0], off: [0.20, -0.62, -0.02] }],
  // both hands low on the pole; he has not moved it in a hundred years
  [2.8, { hips: [0.05, -0.12, -0.21], hipsR: [18, 8, 0], torso: [38, 18, -4], head: [14, 20, 0], off: [0.33, -0.33, -0.18], attach: 0.31, elbowL: 38, offSlide: 0.38 }],
  [3.06, { hips: [0.06, -0.20, -0.21], hipsR: [24, 14, 0], torso: [44, 32, -3], head: [16, 28, 0], attach: 1, curlL: 0.95, offSlide: 0.36 }],
  [3.27, { hips: [0.05, -0.17, -0.22], hipsR: [22, 12, 1], torso: [44, 27, -2], head: [18, 26, 0] }],
  [3.27, { ...slid(.18,[-POLE[0],-POLE[1]]), tip: [0,1,0], edge: [0,0,-1], offSlide: .37, elbowL: 0 }],
  [3.35, { main: [0.375, SUNK + 0.24, -0.04], slide: 0.17, tip: [0.03, 1, 0.02], edge: [0, 0, -1] }],
  [3.45, { hips: [0.02, -0.05, -0.17], hipsR: [14, 0, 1], torso: [32, 4, -2], head: [10, 12, 0], main: [0.31, SUNK + 0.52, 0.06], slide: 0.12, tip: [-0.10, 1, -0.05], edge: [-0.5, 0, -0.9] }],
  // the old salute: heels, and the standard at arm's length, and the left fist on the empty breast
  [3.76, { hips: [0, -0.02, -0.02], hipsR: [2, -1, 0], torso: [8, -3, 0], head: [2, 4, 0], mainRoot: 0.2, main: [0.06, 0.20, 0.42], slide: 0.04, tip: [-0.03, 1, -0.02], edge: [-1, 0, -0.1], attach: 0.7, offSlide: 0 }],
  [4.04, { hips: [-0.03, 0.01, 0], hipsR: [0, -2, 0], torso: [0, -5, 0], head: [0, 2, 0], mainRoot: 0, main: [-0.10, 0.10, 0.54], slide: 0, tip: [0, 1, 0.02], edge: [-0.3, 0, 1], attach: 0, off: [0.16, -0.24, 0.30], offTip: [-0.1, 1, 0.1], offEdge: [-1, -0.05, 0], offFree: 0 }],
  [4.25, { hips: [0, 0.02, 0], torso: [0, -6, 0], head: [0, 1, 0], main: [-0.12, 0.23, 0.53], tip: [0, 1, 0], edge: [0, 0, 1], off: [0.03, -0.10, 0.23] }],
  [4.33, { hips: [0, 0.006, 0], head: [0, 3, 0], main: [-0.12, 0.215, 0.53] }],
  [4.78, { hips: [0, 0.012, 0], hipsR: [0, -2, 0], torso: [0, -6, 0], head: [0, 5, 0], main: [-0.12, 0.22, 0.53], tip: [0, 1, 0], edge: [0, 0, 1], off: [0.03, -0.10, 0.23] }],
  [5.12, { hips: [0, -0.02, 0.01], hipsR: [-8, 2, 1], torso: [-6, 2, -1], head: [0, 8, 0], main: [-0.20, -0.08, 0.40], tip: [0.10, 1, 0.12], edge: [0.1, -0.1, 1], off: [0.14, -0.32, 0.28], curlL: 0.7 }],
  [5.6, { ...P1_IDLE, look: 0.4, breath: 1 }],
  ...introFeet,
] };

// ── stance broken ── folds round the weapon. The knee stops a hand above the water
const KNEE: Key = { offRoot: 1, off: [0.17, 0.63, 0.33], offTip: [-1, 0.1, 0.1], offEdge: [0, -0.35, 1], offFree: 0, curlL: 0.45 };
const crutch: Record<string, { lo: Key; up: Key }> = {
  p1: { lo: { mainRoot: 1, main: [-0.27, 0.93, 0.38], slide: 0.21, tip: [0.06, 1, -0.16], edge: [0, 0, 1], attach: 1, offSlide: 0.40 },
    up: { mainRoot: 1, main: [-0.28, 0.90, 0.36], slide: 0.17, tip: [0.06, 1, -0.05], edge: [0, 0, 1], attach: 1, offSlide: 0.25 } },
  p2: { lo: { mainRoot: 1, main: [-0.276, 1.00, 0.44], tip: [-0.57, -0.78, -0.12], edge: [0, 0.2, 1], attach: 0, ...KNEE },
    up: { mainRoot: 1, main: [-0.28, 1.02, 0.44], tip: [-0.57, -0.78, -0.12], edge: [0, 0.2, 1], attach: 0, ...KNEE } },
};
const noOff = (k: Key): Key => { const { off: _a, offTip: _b, offEdge: _c, offSlide: _d, ...r } = k; void _a; void _b; void _c; void _d; return { ...r, attach: 0, offRoot: 0 }; };
const LOW: Key = { hips: [0, -0.375, -0.04], hipsR: [-8, 20, 2], torso: [-10, 44, 4], head: [-4, 46, 6] };
const home = (s: string) => STANCES[s as 'p1' | 'p2'].idle;
// The weapon catches his weight outside the ribs. The other arm reaches
// for balance, misses and hangs open. Keep a clear line to the breastplate.
const stagger = (s: string): ClipDef => {
  const I = home(s), fl = I.footL!, fr = I.footR!;
  const brace: Key = s === 'p1'
    ? { mainRoot: 1, main: [-0.48, 0.925, 0.22], slide: 0.21, tip: [-0.12, 1, -0.07], edge: [0.62, 0, 1] }
    : { mainRoot: 1, main: [-0.58, 0.92, 0.25], elbowR: -8, tip: [-0.62, -0.76, -0.20], edge: [-0.1, -0.4, 1] };
  const catchL: Key = { off: [0.50, -0.30, 0.13], offTip: [-0.32, 0.4, 1], offEdge: [0, -1, 0.2], offFree: 0.7, curlL: 0.12 };
  return { follow: broken, stance: 'current', to: true, fade: 0.14, lead: { hips: 0.05, torso: 0.02, head: 0 }, keys: [
    [0, { footL: fl, footR: fr }],
    [0.14, { hips: [-0.04, -0.06, -0.12], hipsR: [-26, -10, 5], torso: [-34, -14, 10], head: [-20, -12, 8], main: [-0.48, -0.06, 0.20], tip: s === 'p1' ? [-0.3, 1, -0.3] : [-0.8, 0.3, -0.4], edge: [0.3, 0.2, 1], off: [0.42, -0.10, 0.10], attach: 0, look: 0, footL: fl, footR: [-0.17, -0.22, 0.03, -38, 20] }],
    [0.38, { hips: [-0.045, -0.17, -0.06], hipsR: [-16, 10, 0], torso: [-18, 27, -2], head: [-8, 34, 0], ...brace, ...catchL, footL: [0.16, 0.24, 0, 8, 0], footR: [-0.16, -0.42, 0, -20, 34] }],
    [0.56, { hips: [-0.073, -0.31, -0.04], hipsR: [-9, 18, 3], torso: [-8, 32, 6], head: [-6, 45, 4], off: [0.47, -0.39, 0.20], shrugR: 9 }],
    [0.86, { hips: [-0.082, -0.458, -0.04], hipsR: [-8, 12, 3], torso: [7, 9, -7], head: [10, 49, -5], off: [0.49, -0.56, 0.06], shrugL: -19, curlL: 0.05, footL: [0.16, 0.24, 0, 8, 0], footR: [-0.16, -0.48, 0, -14, 58] }],
    // The left hand falls past the knee on the rebound. Only the weapon
    // arm carries the load. The head is the last thing to fall.
    [1.03, { hips: [-0.054, -0.382, -0.036], torso: [8, -6, -12], head: [3, 33, -9], off: [0.24, -0.70, 0.13], shrugR: 5 }],
    [1.32, { hips: [-0.069, -0.445, -0.042], torso: [4, 6, -13], head: [1, 52, -13], off: [0.39, -0.67, 0.04], shrugL: -14 }],
    [1.88, { hips: [-0.066, -0.432, -0.045], torso: [6, 7, -8], head: [2, 44, -6], off: [0.31, -0.68, -0.04], curlL: 0.28 }],
    [2.38, { hips: [-0.058, -0.41, -0.04], torso: [8, 2, -9], head: [3, 35, -5], off: [0.33, -0.67, -0.06] }],
    [2.90, { hips: [-0.065, -0.435, -0.045], torso: [5, 10, -7], head: [1, 30, -3], ...brace, footL: [0.16, 0.24, 0, 8, 0], footR: [-0.16, -0.48, 0, -14, 58] }],
    [3.30, { hips: [-0.052, -0.26, 0.02], hipsR: [-10, 22, -1], torso: [-10, 36, 1], head: [-2, 24, 0], ...brace, off: [0.36, -0.5, 0.23], footR: [-0.16, -0.48, 0, -14, 52] }],
    [3.62, { hips: [0.01, -0.15, 0], hipsR: [-14, 12, 0], torso: [-14, 24, 0], head: [-2, 10, 0], footL: [0.16, 0.24, 0, 8, 0], footR: [fr[0], (fr[1] - 0.48) / 2, 0.06, -28, 30] }],
    [3.80, { mainRoot: 0, main: [-0.46, -0.34, 0.19], tip: s === 'p1' ? [-0.16, 1, 0.1] : [-0.62, -0.42, -0.51], edge: I.edge, slide: 0, footR: fr, look: 0.4, off: [0.29, -0.50, 0.24], offFree: 0.35 }],
    [4.0, { footL: fl }],
  ] };
};

// ── run through ── pinned on the player's blade, then opened
const critVictim = (s: string): ClipDef => { const c = crutch[s] ?? crutch.p1, I = home(s), fl = I.footL!, fr = I.footR!, FL: Key['footL'] = [0.17, 0.22, 0, 8, 0], FR: Key['footR'] = [-0.17, -0.46, 0, -16, 56]; return { follow: stricken, stance: 'current', to: true, fade: 0.16, lead: { hips: 0.02, torso: 0, head: -0.05 }, keys: [
  [0, { footL: fl, footR: fr }],
  [0.22, { ...LOW, hips: [0, -0.33, -0.02], ...c.lo, look: 0, curlL: 0.95, footL: FL, footR: FR }],
  [0.58, { ...LOW, hips: [0, -0.36, -0.02], ...c.lo }],
  // in
  [0.68, { hips: [0, -0.32, -0.12], hipsR: [-6, 24, 0], torso: [-4, 50, 0], head: [0, 8, 0], offRoot: 0, off: [0.24, -0.30, 0.42], ...claw(1) }],
  [0.80, { torso: [-6, 44, 1], head: [2, -8, 4], attach: 0, off: [0.18, -0.30, 0.50], ...claw(0.1) }],
  [1.15, { hips: [0.01, -0.345, -0.09], torso: [-4, 48, 2], head: [0, 14, 2], off: [0.12, -0.34, 0.50], ...claw(0.6) }],
  [1.50, { hips: [0, -0.335, -0.10], torso: [-4, 46, 1], head: [0, 20, 0], ...noOff(c.lo) }],
  // out
  [1.62, { hips: [-0.03, -0.24, -0.20], hipsR: [-30, 2, 4], torso: [-52, 4, 14], head: [-40, -16, 14], off: [0.44, -0.06, 0.16], ...claw(0) }],
  [1.80, { hips: [-0.04, -0.23, -0.20], hipsR: [-34, 4, 5], torso: [-58, 10, 15], head: [-44, 6, 12], ...noOff(c.lo), off: [0.34, -0.20, 0.24], footL: FL, footR: FR }],
  [2.12, { hips: [0, -0.27, -0.06], hipsR: [-18, 18, 2], torso: [-26, 38, 4], head: [-10, 34, 2], ...noOff(c.up), off: [0.10, -0.42, 0.22], ...claw(0.7), footL: FL, footR: [-0.17, -0.40, 0, -22, 40] }],
  [2.42, { hips: [0, -0.16, 0], hipsR: [-20, 12, 0], torso: [-20, 24, 0], head: [-3, 10, 0], mainRoot: 0, main: [-0.25, -0.32, 0.26], tip: s === 'p1' ? [0.2, 1, 0.1] : [-0.62, -0.4, -0.4], edge: s === 'p1' ? [0.1, -0.1, 1] : [-0.5, 0, 0.8], slide: 0, offSlide: 0, footL: fl, footR: [fr[0], fr[1] - 0.06, 0.04, fr[3] * 0.8, 20], look: 0.4 }],
  [2.58, { footR: fr }],
] }; };
function claw(c: number): Key { return { offTip: [-0.2, 0.8, 0.3], offEdge: [-0.1, 0, 1], offFree: 0, curlL: c }; }

// ── parried ── the weapon is thrown up and out, and takes the arm with it
const parried = (s: string): ClipDef => { const I = home(s), fl = I.footL!, fr = I.footR!; return { follow: recoil, stance: 'current', to: true, fade: 0.08, lead: { hips: -0.03, torso: 0.0, head: -0.04 }, keys: [
  [0.12, { elbowR: 0, hips: [-0.04, -0.02, -0.12], hipsR: [-30, -8, 5], torso: [-46, -14, 12], head: [-14, 0, 6], main: at(-46, -0.50, 0.22, 0.10), ...(s === 'p1' ? cut(-48, 62) : cut(-120, 50)), attach: 0, off: [0.42, -0.02, 0.22], offTip: [0.2, 0.9, 0.2], offEdge: [0.6, 0, 0.8], curlL: 0.05, look: 0, offFree: 0.2 }],
  [0.34, { hips: [-0.05, -0.09, -0.20], hipsR: [-40, -12, 7], torso: [-66, -19, 16], head: [-22, -4, 8], main: at(-66, -0.56, 0.18, -0.06), ...(s === 'p1' ? cut(-19, 43) : cut(-152, 32)), off: [0.44, 0.02, 0.10] }],
  [0.62, { hips: [-0.03, -0.17, -0.17], hipsR: [-36, 4, 4], torso: [-54, 8, 9], head: [-16, 14, 4], main: at(-54, -0.50, -0.22, -0.02), ...(s === 'p1' ? cut(-19, 22) : cut(-140, -22)), off: [0.30, -0.34, 0.22], curlL: 0.4 }],
  // open, winded, all the weight on the back leg
  [1.00, { hips: [-0.02, -0.21, -0.12], hipsR: [-32, 14, 3], torso: [-42, 30, 5], head: [-10, 30, 2], main: at(-42, -0.42, -0.42, 0.04), ...(s === 'p1' ? cut(-15, 13) : cut(-132, -32)), off: [0.16, -0.50, 0.26], offFree: 0.6 }],
  [1.60, { hips: [-0.02, -0.225, -0.11], hipsR: [-32, 15, 3], torso: [-41, 34, 5], head: [-9, 28, 2], main: at(-41, -0.42, -0.43, 0.05), ...(s === 'p1' ? cut(-12, 14) : cut(-130, -32)), off: [0.15, -0.52, 0.26] }],
  [2.04, { hips: [0, -0.11, -0.02], hipsR: [-24, 7, 1], torso: [-22, 14, 0], head: [-3, 8, 0], main: [-0.375, -0.30, 0.18], ...(s === 'p1' ? cut(8, 58) : cut(-150, -30)), look: 0.5, off: [0.18, -0.42, 0.24] }],
], feet: { R: [[0.03, 0.24, fr[0] - 0.05, fr[1] - 0.30, -56, 0.06], [1.72, 2.06, fr[0], fr[1], fr[3], 0.05]], L: [[0.26, 0.50, fl[0] + 0.02, fl[1] - 0.16, 14, 0.07], [2.04, 2.30, fl[0], fl[1], fl[3], 0.04]], heelL: [[0, 0], [0.1, -10], [0.3, -14], [0.5, 0]] } }; };

const flinch: ClipDef = { stance: 'current', to: true, upper: true, fade: 0.05, keys: [[0.08, { torso: [-22, -2, 3] }]] };

// ── transition ── he plants it at his right hand, a little behind, so the cloth hangs at his back; what he pulls against is always in view
const T_POLE: V3 = [-0.42, 0.601, -0.045], T_SLIDE = 0.46;               // grip mark 0.22 m lower than it would stand
const T_EDGE: V3 = [0.92, 0, 0.39];
const T_HAND: Key = { mainRoot: 1, main: [T_POLE[0], T_POLE[1] + T_SLIDE, T_POLE[2]], slide: T_SLIDE, tip: [0, 1, 0], edge: T_EDGE };
const WRIST: Key = { offRoot: 1, off: [T_POLE[0] + 0.159, T_POLE[1] + T_SLIDE + 0.035, T_POLE[2] - 0.042], offTip: [0.2, 0.9, -0.3], offEdge: [-1, 0, -0.4], offFree: 0, curlL: 0.9 };
const SWORD = { at: [0.27, 0.80, 0.66] as V3, tip: [-0.10, -1, 0.16] as V3, edge: [-1, 0.1, 0] as V3 };   // another man's sword, standing in the mud
const transition: ClipDef = { stance: 'p1', to: false, fade: 0.2, lead: { hips: 0.08, torso: 0.03, head: 0.05 }, hold: [[2.62, 'bossSword', { ...SWORD, tip: [-.105, -1, .212] }], [4.0, 'standard', { at: T_POLE, tip: [0, 1, 0], edge: T_EDGE }], [5.92, 'bossSword', 'R']], keys: [
  // struck to the heart; the standard dips, and must not
  [0.22, { hips: [-0.02, -0.12, -0.12], hipsR: [-14, 6, 3], torso: [-12, 32, 5], head: [-4, 44, 4], main: [-0.392, -0.248, 0.30], tip: [0.035, 1, 0.5], edge: [0, -0.4, 1], off: [0.04, -0.36, 0.26], offTip: [0, 1, 0.2], offEdge: [-1, -0.1, 0], offFree: 0, curlL: 0.6, look: 0 }],
  [0.62, { hips: [0.02, -0.21, -0.14], hipsR: [-20, 14, -2], torso: [-20, 44, -3], head: [-8, 52, 0], main: [-0.393, -0.31, 0.325], tip: [0.01, 1, 0.8], edge: [0, -0.6, 1], off: [0.0, -0.38, 0.24] }],
  [0.98, { hips: [-0.03, -0.12, -0.08], hipsR: [-14, 6, 2], torso: [-24, 20, 2], head: [-24, 14, 0], main: [-0.34, -0.10, 0.30], tip: [-0.05, 1, 0.12], edge: [0, -0.1, 1], off: [-0.06, -0.28, 0.32] }],
  // up, and down, with everything
  [1.42, { hips: [-0.03, 0.03, -0.02], hipsR: [-22, -4, 0], torso: [-46, -8, 0], head: [-44, 0, 0], mainRoot: 1, main: [-0.44, 1.62, -0.10], tip: [0, 1, 0], edge: T_EDGE, attach: 1, offSlide: 0.12, slide: 0.16, curlL: 0.95 }],
  [1.64, { main: [-0.589, 1.52, -0.164], slide: 0.206, elbowR: 0, shrugR: 7 }],
  [1.80, { hips: [0.065, -0.22, -0.03], hipsR: [-30, 18, -4], torso: [-55, 31, 11], head: [-49, 25, 3], ...T_HAND, offSlide: 0.38, elbowR: 0, shrugR: -5 }],
  [1.862, { hips: [0.026, -0.309, -0.046], torso: [-62, 47, 15], head: [-54, 41, 6], shrugR: 7, ...T_HAND, breath: 0.25, offSlide: 0.56 }],
  [1.96, { hips: [0.018, -0.275, -0.03], torso: [-62, 41, 12], head: [-57, 47, 5], shrugR: 3, ...T_HAND }],
  // it stands without him. He looks up at it
  [2.46, { hips: [-0.02, -0.08, 0.0], hipsR: [-24, 4, 0], torso: [-46, 6, 0], head: [-84, -16, 0], ...T_HAND, attach: 0.95, offSlide: 0.74, breath: 1, shrugR: 0 }],
  [2.66, { torso: [-40, 6, 0], head: [-70, -14, 0], attach: 0, ...T_HAND, off: [0.27, -0.64, 0.12], offTip: [0, 0.5, 1], offEdge: [0, -0.8, 0.5], curlL: 0.3, offFree: 0.5 }],
  // one: he simply walks away, and is held
  [2.92, { hips: [0.04, -0.09, 0.22], hipsR: [-10, 8, -2], torso: [-30, 14, -3], head: [4, 16, 0], ...T_HAND, off: [0.30, -0.62, 0.10] }],
  [3.02, { hips: [0.05, -0.11, 0.26], hipsR: [-20, 4, -4], torso: [-52, 6, -9], head: [-20, 8, -6], ...T_HAND }],
  [3.20, { hips: [0.02, -0.12, 0.12], hipsR: [-30, 8, 0], torso: [-60, 16, 0], head: [-92, 26, 0], ...T_HAND, off: at(-60, 0.04, -0.20, 0.34), offTip: [-0.3, 0.9, 0.4], offEdge: [-1, -0.3, -0.4], curlL: 0.2, offFree: 0 }],
  // two: with the other hand pulling on his bound arm
  [3.36, { hips: [0.0, -0.22, 0.10], hipsR: [-34, 12, 2], torso: [-70, 24, 4], head: [-90, 34, 0], ...T_HAND, ...WRIST }],
  [3.52, { hips: [0.14, -0.22, 0.30], hipsR: [-26, 2, -10], torso: [-58, -4, -20], head: [-60, -8, -14], ...T_HAND }],
  [3.62, { hips: [0.14, -0.23, 0.31], torso: [-60, -3, -20], head: [-64, -4, -14], ...T_HAND }],
  [3.78, { hips: [0.04, -0.26, 0.14], hipsR: [-34, 16, 0], torso: [-66, 34, 0], head: [-78, 50, 0], ...T_HAND, ...WRIST }],
  [3.86, { hips: [0.04, -0.27, 0.14], torso: [-66, 37, 0], head: [-78, 54, 0], ...T_HAND }],
  // three
  [3.935, { hips: [0.081, -0.25, 0.214], torso: [-67, 19, -10], ...T_HAND, ...WRIST, shrugR: 11, breath: 0 }],
  [3.995, { hips: [0.118, -0.2, 0.197], hipsR: [-22, 0, -13], torso: [-52, -10, -29], head: [-76, 18, -13], ...T_HAND, ...WRIST }],
  [4.017, { ...T_HAND, ...WRIST, mainFree: 0, shrugR: 9 }],
  [4.057, { hips: [0.123, -0.2, 0.21], head: [-68, -11, -19], mainRoot: 1, main: [-0.352, 1.142, 0.043], curlR: 0.65, offRoot: 1, off: [-0.22, 1.11, 0.088], shrugR: 7 }],
  [4.155, { breath: 1.48, shrugR: -7, hips: [0.176, -0.14, 0.46], hipsR: [4, 14, -4], torso: [12, 19, -17], head: [-29, -18, -11], mainRoot: 0, main: [-0.50, 0.02, 0.10], slide: 0, tip: [0.2, 0.9, 0.2], edge: [-0.9, 0.2, 0.4], mainFree: 0.3, curlR: 0.05, offRoot: 0, off: [0.34, -0.14, 0.24], offFree: 0.5, curlL: 0.2 }],
  [4.30, { hips: [0.085, -0.29, 0.40], hipsR: [18, 24, 2], torso: [39, 52, 6], head: [14, 26, 0], main: [-0.526, -0.123, 0.271], tip: [0.2, 0.7, 0.6], edge: [0, -0.6, 1], off: [0.42, -0.56, 0.06] }],
  // the hand. He had forgotten he had one
  [4.445, { main: [-0.467, -0.209, 0.29], curlR: 0.05 }],
  [4.54, { head: [2, 42, -8], curlR: 0.16, shrugR: -9, off: [0.34, -0.56, -0.01] }],
  [4.80, { shrugR: -4, hips: [0, -0.12, 0.26], hipsR: [-4, 5, 0], torso: [-8, 12, 0], head: [-6, 20, -5], main: [-0.10, 0.02, 0.43], tip: [-1, 0.2, 0.1], edge: [0, 1, 0.15], mainFree: 0, curlR: 0.28, off: [0.29, -0.65, 0.05] }],
  [5.12, { torso: [-7, 15, 0], head: [-7, 22, -6], main: [-0.09, 0.05, 0.41], tip: [-1, 0.15, -0.2], edge: [0, 1, 0.05], curlR: 0.10 }],
  [5.214, { curlR: 0.38, main: [-0.097, 0.045, 0.402] }],
  [5.36, { hips: [0, -0.12, 0.25], torso: [-6, 16, 1], head: [-6, 24, -6], main: [-0.09, 0.03, 0.40], tip: [-1, 0.1, 0.2], edge: [0.1, 1, 0.05], curlR: 0.75 }],
  // then the sword
  [5.56, { hips: [0.02, -0.14, 0.25], hipsR: [4, 10, 0], torso: [14, 24, 0], head: [30, 40, 0], main: [-0.10, -0.32, 0.36], tip: [-0.6, 0.4, 0.6], edge: [0.4, -0.2, 1], curlR: 0.2 }],
  [5.88, { hips: [0.05, -0.28, 0.24], hipsR: [14, 24, 0], torso: [32, 48, 0], head: [28, 48, 0], mainRoot: 1, main: SWORD.at, tip: SWORD.tip, edge: SWORD.edge, curlR: 0.95 }],
  [6.04, { hips: [0.05, -0.30, 0.24], hipsR: [14, 26, 0], torso: [32, 50, 0], head: [26, 46, 0], main: SWORD.at, tip: SWORD.tip, edge: SWORD.edge, attach: 0.8, curlL: 0.95, offSlide: 0 }],
  [6.22, { hips: [0.04, -0.26, 0.22], hipsR: [12, 20, 0], torso: [28, 42, 0], main: [0.265, 0.86, 0.66], tip: [-0.08, -1, 0.14], edge: SWORD.edge, attach: 1 }],
  // out of the mud, slowly, then all at once
  [6.62, { hips: [0.03, -0.12, 0.18], hipsR: [6, 6, 0], torso: [16, 14, 0], head: [16, 26, 0], main: [0.18, 1.24, 0.66], tip: [-0.04, -1, 0.12], edge: SWORD.edge }],
  [6.90, { hips: [0, -0.06, 0.12], hipsR: [-8, 0, 0], torso: [-14, 2, 0], head: [6, 14, 0], mainRoot: 0.4, main: [-0.18, 0.70, 0.52], tip: [-0.40, -0.75, 0.55], edge: [-0.9, 0.1, -0.5], attach: 0, off: [0.26, -0.20, 0.36], offTip: [-0.2, 0.8, 0.5], offEdge: [0.4, -0.2, 1], curlL: 0.2 }],
  [7.22, { hips: [0, -0.22, 0.14], hipsR: [-14, 22, 0], torso: [-24, 48, 0], head: [-6, 44, 0], mainRoot: 0, main: [-0.44, -0.36, 0.16], ...cut(-95, -24), off: [0.22, -0.46, 0.30] }],
  // everything he did not say
  [7.52, { hips: [0, 0.0, 0.24], hipsR: [-6, -10, 0], torso: [-6, -16, 0], head: [0, -26, 0], main: [-0.80, -0.20, -0.04], ...cut(-100, -22), off: [0.78, -0.18, 0.0], offTip: [0.1, 0.4, 1], offEdge: [0.9, 0.3, 0.1], curlL: 0.05, offFree: 0 }],
  [7.80, { hips: [0, 0.015, 0.25], hipsR: [-6, -13, 0], torso: [-6, -23, 0], head: [0, -36, 0], main: [-0.84, -0.06, -0.12], ...cut(-104, -16), off: [0.704, 0.21, 0.086] }],
  [8.20, { torso: [-4, -21, 2], head: [6, -34, 3], main: [-0.84, -0.08, -0.11], ...cut(-104, -18), off: [0.682, 0.184, 0.059] }],
  [8.75, { off: [0.63, 0.06, 0.144], curlL: 0.52, torso: [-8, -23, -2], head: [-7, -36, -3], hips: [0, 0.01, 0.25], main: [-0.84, -0.06, -0.12], ...cut(-106, -16) }],
  // and it goes out of him, forward, into the thing that is left
  [9.35, { hips: [0, -0.20, 0.21], hipsR: [-14, 20, 0], torso: [-18, 50, 0], head: [-2, 50, 0], main: [-0.40, -0.44, 0.06], ...cut(-125, -34), off: [0.26, -0.50, 0.18], ...claw(0.3), offFree: 0.6 }],
  [9.90, { hips: [0, -0.19, 0.19], torso: [-20, 48, -1], head: [-4, 46, 0] }],
  [10.35, { hips: [0.02, -0.15, 0.10], torso: [-24, 40, -2], head: [-2, 8, 0], hipsR: [-22, 15, 0] }],
  [10.95, { ...P2_IDLE, look: 0.8, slide: 0, mainRoot: 0 }],
], feet: { L: [[0.22, 0.50, 0.16, 0.05, 14, 0.07], [1.00, 1.30, 0.13, 0.17, 0, 0.06], [2.66, 2.90, 0.15, 0.48, 8, 0.07], [3.02, 3.20, 0.17, 0.34, 6, 0.04], [3.38, 3.52, 0.24, 0.52, 24, 0.05], [3.92, 4.12, 0.20, 0.78, 18, 0.09], [4.40, 4.72, 0.16, 0.46, 10, 0.06], [6.96, 7.20, 0.18, 0.42, 10, 0.07], [10.48, 10.84, 0.15, 0.25, 8, 0.04]],
  R: [[0.02, 0.24, -0.17, -0.38, -40, 0.07], [0.60, 0.92, -0.18, -0.10, -44, 0.06], [2.50, 2.70, -0.16, -0.04, -34, 0.04], [4.04, 4.28, -0.15, 0.30, -30, 0.08], [4.78, 5.10, -0.16, 0.06, -34, 0.05], [7.26, 7.50, -0.21, 0.0, -40, 0.10], [10.06, 10.42, -0.17, -0.20, -44, 0.03]] } };

export const COMMON: ClipBook = { vigil, hear, intro, stagger, critVictim, parried, flinch, transition };
