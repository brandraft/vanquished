// Shared skeletons. Units: metres. Y up, +Z is the character's forward, +X is the character's LEFT.
// Rest pose = A-pose with arms 45 degrees down. EVERY bone has identity rest rotation (axes aligned to world);
// a bone's local rest position is rest(bone) - rest(parent). The sculpt tool reads the exported JSON of this file.
export type V3 = [number, number, number];
export interface BoneDef { name: string; parent: string | null; rest: V3 }
export interface SkeletonDef { name: 'player' | 'boss'; height: number; bones: BoneDef[] }

const S = Math.SQRT1_2;

function humanoid(name: 'player' | 'boss', height: number, d: {
  hips: V3; spine1: V3; spine2: V3; chest: V3; neck: V3; head: V3;
  clav: V3; shoulder: V3; /** right shoulder relative to the mirrored left one */ slump?: V3; upper: number; fore: number; palm: number;
  thigh: V3; shin: V3; foot: V3; toe: V3;
}): SkeletonDef {
  const b: BoneDef[] = [
    { name: 'root', parent: null, rest: [0, 0, 0] },
    { name: 'hips', parent: 'root', rest: d.hips },
    { name: 'spine1', parent: 'hips', rest: d.spine1 },
    { name: 'spine2', parent: 'spine1', rest: d.spine2 },
    { name: 'chest', parent: 'spine2', rest: d.chest },
    { name: 'neck', parent: 'chest', rest: d.neck },
    { name: 'head', parent: 'neck', rest: d.head },
  ];
  for (const [s, k] of [['L', 1], ['R', -1]] as const) {
    const m = (v: V3): V3 => [v[0] * k, v[1], v[2]];
    const o = k < 0 && d.slump ? d.slump : [0, 0, 0], sh: V3 = [d.shoulder[0] + o[0], d.shoulder[1] + o[1], d.shoulder[2] + o[2]];
    const along = (t: number): V3 => [(sh[0] + S * t) * k, sh[1] - S * t, sh[2]];
    b.push(
      { name: 'clavicle' + s, parent: 'chest', rest: m([d.clav[0], d.clav[1] + o[1] * 0.25, d.clav[2]]) },
      { name: 'upperArm' + s, parent: 'clavicle' + s, rest: m(sh) },
      { name: 'forearm' + s, parent: 'upperArm' + s, rest: along(d.upper) },
      { name: 'hand' + s, parent: 'forearm' + s, rest: along(d.upper + d.fore) },
      // fingersA = proximal phalanges of all four fingers, fingersB = the rest. thumb = whole thumb.
      { name: 'fingersA' + s, parent: 'hand' + s, rest: along(d.upper + d.fore + d.palm) },
      { name: 'fingersB' + s, parent: 'fingersA' + s, rest: along(d.upper + d.fore + d.palm * 1.45) },
      { name: 'thumb' + s, parent: 'hand' + s, rest: (() => { const p = along(d.upper + d.fore + d.palm * 0.35); return [p[0], p[1], p[2] + d.palm * 0.32] as V3; })() },
      { name: 'thigh' + s, parent: 'hips', rest: m(d.thigh) },
      { name: 'shin' + s, parent: 'thigh' + s, rest: m(d.shin) },
      { name: 'foot' + s, parent: 'shin' + s, rest: m(d.foot) },
      { name: 'toe' + s, parent: 'foot' + s, rest: m(d.toe) },
    );
  }
  return { name, height, bones: b };
}

export const PLAYER_SKELETON = humanoid('player', 1.78, {
  hips: [0, 0.97, 0], spine1: [0, 1.08, 0], spine2: [0, 1.22, -0.005], chest: [0, 1.35, -0.015],
  neck: [0, 1.515, -0.01], head: [0, 1.60, 0.012],
  clav: [0.035, 1.46, 0.005], shoulder: [0.19, 1.435, -0.012], upper: 0.320, fore: 0.262, palm: 0.097,
  thigh: [0.097, 0.935, 0], shin: [0.108, 0.50, 0.012], foot: [0.112, 0.085, -0.02], toe: [0.118, 0.028, 0.125],
});

export const BOSS_SKELETON = humanoid('boss', 3.35, { // bent by ages: ribs back, head and arms hang forward of them, right shoulder dragged down
  hips: [0, 1.82, 0], spine1: [0, 2.02, 0], spine2: [0, 2.28, -0.04], chest: [0, 2.52, -0.085],
  neck: [0, 2.80, 0.005], head: [0, 2.915, 0.135],
  clav: [0.07, 2.73, 0.01], shoulder: [0.445, 2.70, -0.005], slump: [-0.005, -0.10, 0.05], upper: 0.60, fore: 0.56, palm: 0.20,
  thigh: [0.20, 1.76, 0], shin: [0.225, 0.96, 0.02], foot: [0.235, 0.155, -0.045], toe: [0.25, 0.05, 0.235],
});

export const boneIndex = (s: SkeletonDef) => new Map(s.bones.map((b, i) => [b.name, i]));

// WEAPON SPACE (all weapons, both characters): origin = centre of the main (right hand) grip,
// +Y runs along the weapon toward the tip, +Z is the leading (cutting) edge, +X the flat.
// `base`/`tip` are the damaging segment along +Y; `off` is where the second hand grips; `r` the hit radius.
export interface WeaponDef { id: string; base: number; tip: number; off: number | null; r: number; pommel: number }
export const WEAPONS = {
  sword:      { id: 'sword',      base: 0.12, tip: 0.96, off: -0.09, r: 0.10, pommel: -0.13 },
  shield:     { id: 'shield',     base: 0, tip: 0, off: null, r: 0, pommel: 0 },        // origin at the hand grip, +Z faces outward, +Y up
  greatsword: { id: 'greatsword', base: 0.18, tip: 1.52, off: -0.24, r: 0.13, pommel: -0.34 },
  bladeR:     { id: 'bladeR',     base: 0.09, tip: 0.72, off: null, r: 0.10, pommel: -0.10 },
  bladeL:     { id: 'bladeL',     base: 0.09, tip: 0.63, off: null, r: 0.10, pommel: -0.10 },
  flask:      { id: 'flask',      base: 0, tip: 0, off: null, r: 0, pommel: 0 },
  // The Standard: grip is 1.35 m above the butt spike. Yard (cross-bar) centre at +2.55, spearhead tip at +3.25.
  standard:   { id: 'standard',   base: 0.9, tip: 3.25, off: -0.75, r: 0.30, pommel: -1.35 },
  bossSword:  { id: 'bossSword',  base: 0.35, tip: 2.25, off: -0.33, r: 0.26, pommel: -0.48 },
} as const satisfies Record<string, WeaponDef>;
export type WeaponId = keyof typeof WEAPONS;
