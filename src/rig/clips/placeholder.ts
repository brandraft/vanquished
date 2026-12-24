// Generic motion for any move that has no authored clip yet, derived from its frame data, so gameplay can be built.
import type { Move } from '../../core/moves.ts';
import type { ClipDef } from '../clip.ts';
import type { Key } from '../pose.ts';
export function placeholder(name: string, m: Move, kind: 'player' | 'boss'): ClipDef {
  const stance = /^(sns|gs|tb|p1|p2)\./.exec(name)?.[1] ?? (kind === 'boss' ? 'current' : 'current'), h = m.hits?.[0], fwd = m.root?.at(-1)?.[1] ?? 0, u = kind === 'boss' ? 1.88 : 1;
  if (!h) return { stance, keys: m.loop ? [[0, {}]] : [[m.dur * 0.3, { hips: [0, -0.16, -0.05], torso: [0, 28, 0], head: [0, 24, 0] }], [m.dur * 0.7, { hips: [0, -0.12, 0], torso: [0, 20, 0] }]], to: true };
  const two = stance === 'gs' ? { attach: 1 } : {}, a = Math.max(0.1, h.t0 - 0.28), wind: Key = { hips: [0, -0.06, -0.1], hipsR: [-35, 0, 0], torso: [-55, 2, 0], head: [0, 5, 0], main: [-0.30, 0.08, -0.02], tip: [-0.5, 0.6, -0.6], edge: [-0.6, 0.2, 0.7], ...two };
  return { stance, to: true, keys: [
    [a, wind], [h.t0 - 0.05, { main: [-0.36, 0.0, 0.18], tip: [-0.9, 0.2, 0.3], edge: [0.3, -0.2, 0.9] }],
    [(h.t0 + h.t1) / 2, { hips: [0, -0.12, 0.1], hipsR: [10, 4, 0], torso: [18, 14, 0], main: [-0.02, -0.12, 0.46], tip: [0, -0.02, 1], edge: [1, -0.2, 0] }],
    [h.t1 + 0.04, { torso: [45, 16, 0], hipsR: [25, 4, 0], main: [0.28, -0.28, 0.26], tip: [0.9, -0.2, -0.1], edge: [0, -0.3, -1] }],
    [h.t1 + (m.dur - h.t1) * 0.4, { torso: [48, 18, 0], main: [0.28, -0.32, 0.2] }] ],
    feet: { L: [[h.t0 - 0.2, h.t0, 0.12, fwd / u + 0.24]], R: [[h.t1 + 0.05, h.t1 + 0.3, -0.14, fwd / u - 0.2]] } };
}
