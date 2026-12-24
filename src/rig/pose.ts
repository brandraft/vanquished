// A pose is one flat vector of channels. Clips key groups of channels; layers blend whole vectors; the solver turns it into bones.
// Space: root space. +Z forward, +X character's LEFT, Y up. Lengths in "units": 1 unit = 1 m for the player, 1.88 m for the boss.
import { DEG, hypot3, quatLength, qrot, qweapon, vec, quat, type F } from './math.ts';
import type { V3 } from './skeleton.ts';

export const C = {
  hips: 0, hipsR: 3, torso: 6, head: 9,
  main: 12, mainRad: 15, mainQ: 16,      // mainRad / offRad are derived: they keep hand paths on true arcs
  off: 20, offRad: 23, offQ: 24,
  mainRoot: 28, offRoot: 29, mainFree: 30, offFree: 31, attach: 32, slide: 33,
  elbowR: 34, elbowL: 35, kneeR: 36, kneeL: 37, shrugR: 38, shrugL: 39, curlR: 40, curlL: 41,
  look: 42, turn: 43, tumble: 44, tumbleRoll: 45, ground: 46, breath: 47, offSlide: 48,
  palmL: 49, palmR: 50, kneelL: 51, kneelR: 52,
  footL: 53, footR: 58,                  // x, z, lift, yaw, pitch
  toeBraceR: 63,
  // What a recorded person does and the channels above cannot say. 0 = the solver's own choice, so everything written before them is unchanged.
  waist: 64, ribs: 67, nape: 70,         // turn vectors: what the lower spine, the upper spine and the neck do beside the even curve from pelvis to ribs to face
  protR: 73, protL: 74,                  // shoulder forward (+) or drawn back (-)
  rollR: 75, rollL: 76,                  // sole on its outer (+) or inner (-) edge
  raiseR: 77, raiseL: 78,                // the knee points higher than ahead: sitting, kneeling, lying
} as const;
/** first of the channels that were added; the feet end before it */ export const EXT = 64;
export const N = 80;
export type Pose = F;
export const newPose = (): Pose => { const p = new Float64Array(N); p[C.mainQ + 3] = 1; p[C.offQ + 3] = 1; p[C.look] = 1; p[C.breath] = 1; p[C.curlR] = p[C.curlL] = 0.9; return p; };

/** What an animator writes. Every field is optional; a key only touches the groups it names. Angles in degrees. */
export interface Key {
  hips?: V3;      // offset of the pelvis from its standing place: [left, up, forward]
  hipsR?: V3;     // pelvis [yaw, pitch, roll]  yaw + = turns to his left, pitch + = leans forward, roll + = left side up (leans right)
  torso?: V3;     // rib-cage [yaw, pitch, roll], ABSOLUTE in root space (not relative to the hips); the spine spreads the difference
  head?: V3;      // face [yaw, pitch, roll], ABSOLUTE; the lookAt target is mixed in by `look`
  main?: V3;      // right hand, offset from the point midway between the shoulders, along root axes
  tip?: V3;       // direction the main weapon points (without `edge`: the edge stays as close as it can to the previous key)
  edge?: V3;      // direction its cutting edge faces. In a cut this is the direction of travel
  off?: V3; offTip?: V3; offEdge?: V3;   // same for the left hand (blade, or empty hand: tip = thumb direction, edge = finger direction). Shield: offTip = its top, offEdge = where its face looks
  mainRoot?: number; offRoot?: number;   // 1 = main/off are measured from the root ground point instead (for planting things)
  mainFree?: number; offFree?: number;   // 1 = wrist relaxed along the forearm, tip/edge ignored
  attach?: number;                       // 1 = left hand holds the main weapon's `off` grip
  slide?: number;                        // right hand slides this far up (+) or down (-) the shaft
  offSlide?: number;                     // attached left hand slides this far up (+) or down (-) from the `off` grip
  elbowR?: number; elbowL?: number;      // extra elbow swivel, + = up and outward
  kneeR?: number; kneeL?: number;        // extra knee swivel, + = outward
  shrugR?: number; shrugL?: number;      // extra shoulder raise in degrees
  curlR?: number; curlL?: number;        // 0 open .. 1 fist
  look?: number;                         // how much the head follows actor.lookAt
  turn?: number;                         // whole body yaw, may exceed 360 for spins
  tumble?: number; tumbleRoll?: number;  // whole body pitch / roll around the pelvis (forward roll = 0 -> 360)
  ground?: number;                       // 1 = body is shifted vertically so its lowest point rests on the ground
  breath?: number;
  palmL?: number; palmR?: number;  // weight of an open palm braced flat on the ground
  kneelL?: number; kneelR?: number; // support on a kneecap, toes pointing into the ground
  toeBraceR?: number; // transfer support from the knee to the planted toes
  waist?: V3; ribs?: V3; nape?: V3; protR?: number; protL?: number; rollR?: number; rollL?: number; raiseR?: number; raiseL?: number; // see C
  footL?: [x: number, z: number, lift: number, yaw: number, pitch: number]; footR?: [number, number, number, number, number]; // free feet in root space; prefer `feet` steps
}
export const GROUPS: { name: keyof Key | 'mainPos' | 'offPos' | 'mainRot' | 'offRot'; at: number; n: number; rot?: boolean; part: 'hips' | 'torso' | 'head' | 'main' | 'off' | 'foot' }[] = [
  { name: 'hips', at: C.hips, n: 3, part: 'hips' }, { name: 'hipsR', at: C.hipsR, n: 3, part: 'hips' }, { name: 'torso', at: C.torso, n: 3, part: 'torso' }, { name: 'head', at: C.head, n: 3, part: 'head' },
  { name: 'mainPos', at: C.main, n: 4, part: 'main' }, { name: 'mainRot', at: C.mainQ, n: 4, rot: true, part: 'main' },
  { name: 'offPos', at: C.off, n: 4, part: 'off' }, { name: 'offRot', at: C.offQ, n: 4, rot: true, part: 'off' },
  ...(['mainRoot', 'offRoot', 'mainFree', 'offFree', 'attach', 'slide', 'offSlide', 'elbowR', 'elbowL', 'kneeR', 'kneeL', 'shrugR', 'shrugL', 'curlR', 'curlL', 'look', 'turn', 'tumble', 'tumbleRoll', 'ground', 'breath', 'palmL', 'palmR', 'kneelL', 'kneelR', 'toeBraceR'] as const)
    .map(name => ({ name, at: C[name], n: 1, part: (name === 'turn' || name.startsWith('tumble') || name === 'ground' || name === 'toeBraceR' || name.startsWith('knee') ? 'hips' : name.startsWith('off') || name.endsWith('L') || name === 'attach' ? 'off' : name === 'look' ? 'head' : 'main') as 'hips' })),
  { name: 'footL', at: C.footL, n: 5, part: 'foot' }, { name: 'footR', at: C.footR, n: 5, part: 'foot' },
  { name: 'waist', at: C.waist, n: 3, part: 'torso' }, { name: 'ribs', at: C.ribs, n: 3, part: 'torso' }, { name: 'nape', at: C.nape, n: 3, part: 'head' }, { name: 'protR', at: C.protR, n: 1, part: 'main' }, { name: 'protL', at: C.protL, n: 1, part: 'off' },
  { name: 'rollR', at: C.rollR, n: 1, part: 'hips' }, { name: 'rollL', at: C.rollL, n: 1, part: 'hips' }, { name: 'raiseR', at: C.raiseR, n: 1, part: 'hips' }, { name: 'raiseL', at: C.raiseL, n: 1, part: 'hips' },
];
const ANG = new Set(['hipsR', 'torso', 'head', 'elbowR', 'elbowL', 'kneeR', 'kneeL', 'shrugR', 'shrugL', 'turn', 'tumble', 'tumbleRoll', 'waist', 'ribs', 'nape', 'protR', 'protL', 'rollR', 'rollL']);
const q = quat();
/** write a key into a pose vector; returns the set of groups it touched */
export function applyKey(p: Pose, k: Key, touched?: Set<string>): Pose {
  const T = (s: string) => { touched?.add(s); };
  for (const g of GROUPS) {
    const v = (k as Record<string, unknown>)[g.name];
    if (v === undefined) continue;
    T(g.name);
    if (g.part === 'foot') { const f = v as number[]; for (let i = 0; i < 5; i++) p[g.at + i] = i > 2 ? f[i] * DEG : f[i]; }
    else if (typeof v === 'number') p[g.at] = ANG.has(g.name) ? v * DEG : v;
    else for (let i = 0; i < 3; i++) p[g.at + i] = ANG.has(g.name) ? (v as V3)[i] * DEG : (v as V3)[i];
  }
  const hand = (pos: V3 | undefined, tip: V3 | undefined, edge: V3 | undefined, at: number, qa: number, name: string) => {
    if (pos) { p[at] = pos[0]; p[at + 1] = pos[1]; p[at + 2] = pos[2]; p[at + 3] = Math.hypot(...pos); T(name + 'Pos'); }
    if (tip) { if (!edge) { q.set(p.subarray(qa, qa + 4)); const e = qrot(vec(), q, vec(0, 0, 1)); edge = [e[0], e[1], e[2]]; } qweapon(q, vec(...tip), vec(...edge)); p.set(q, qa); T(name + 'Rot'); }
  };
  hand(k.main, k.tip, k.edge, C.main, C.mainQ, 'main'); hand(k.off, k.offTip, k.offEdge, C.off, C.offQ, 'off');
  return p;
}
export const fixQuat = (p: Pose, a: number) => { const l = quatLength(p, a) || 1; p[a] /= l; p[a + 1] /= l; p[a + 2] /= l; p[a + 3] /= l; };
export const fixArc = (p: Pose, a: number) => { const l = hypot3(p[a], p[a + 1], p[a + 2]); if (l > 0.08 && p[a + 3] > 0.08) { const s = p[a + 3] / l; p[a] *= s; p[a + 1] *= s; p[a + 2] *= s; } };
/** o = a + (b - a) * w for a whole pose */
export function mix(o: Pose, a: Pose, b: Pose, w: number, from = 0, to = N) {
  // The gait mixes in place. Read both original quaternions before writing their channels.
  for (let at = from; at < to; at++) {
    if ((at !== C.mainQ && at !== C.offQ) || to < at + 4) {
      o[at] = a[at] + (b[at] - a[at]) * w;
      continue;
    }
    const s = a[at] * b[at] + a[at + 1] * b[at + 1] + a[at + 2] * b[at + 2] + a[at + 3] * b[at + 3] < 0 ? -1 : 1;
    for (let i = at; i < at + 4; i++) o[i] = a[i] * (1 - w) + b[i] * s * w; fixQuat(o, at); at += 3;
  }
}
