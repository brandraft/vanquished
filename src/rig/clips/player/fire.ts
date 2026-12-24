// The watchfire. A tired man in fourteen kilos of kit gets down onto the ground, rests, and gets up again.
// Down: a look at the place, a step, the iron goes to the ground with the fist round it, over the right foot, seat last, the trunk falls after it, the left leg slides out, one breath.
// Up: chest over the raised foot, hands on the iron and the knee, the seat leaves the ground, the left boot comes under him, the head last.
// Body and grips are written here. Where the hands go is planned on the ground (tools/motion-player/fire.mjs) and baked into fireHands.ts.
import type { ClipBook, ClipDef } from '../../clip.ts';
import type { Key } from '../../pose.ts';
import { STANCES } from '../../stances.ts';
import { HANDS } from './fireHands.ts';
type V = [number, number, number];
interface Lie { id: 'sword' | 'shield' | 'greatsword' | 'bladeR' | 'bladeL'; hand: 'R' | 'L'; at: V; tip: V; edge: V }
/** where each piece lies while he rests: beside him, in reach */
export const LIE: Record<string, Lie[]> = {
  none: [],
  sns: [{ id: 'sword', hand: 'R', at: [-0.43, 0.035, -0.10], tip: [-0.16, 0, 1], edge: [-1, 0, -0.16] }, { id: 'shield', hand: 'L', at: [0.50, 0.09, -0.20], tip: [0.25, 0.10, 1], edge: [0.05, -1, 0.10] }],
  gs: [{ id: 'greatsword', hand: 'R', at: [-0.46, 0.04, -0.06], tip: [-0.30, 0, -1], edge: [-1, 0, 0.30] }],
  tb: [{ id: 'bladeR', hand: 'R', at: [-0.43, 0.035, -0.10], tip: [-0.18, 0, 1], edge: [-1, 0, -0.18] }, { id: 'bladeL', hand: 'L', at: [0.45, 0.03, -0.16], tip: [0.30, 0, 1], edge: [1, 0, -0.30] }],
};
const down = (s: string, t: number): ClipDef['hold'] => (LIE[s] ?? []).map(w => [t, w.id, { at: w.at, tip: w.tip, edge: w.edge }]);
const up = (s: string, t: number): ClipDef['hold'] => (LIE[s] ?? []).map(w => [t, w.id, w.hand]);
/** the fist round its iron as it lies; an empty hand open instead */
const grip = (s: string, hand: 'R' | 'L', curl = 0.95, tip?: V, edge?: V): Key => { const w = (LIE[s] ?? []).find(x => x.hand === hand), T = tip ?? w?.tip, E = edge ?? w?.edge; if (!w) return hand === 'R' ? { mainFree: 0.6, curlR: 0.35 } : { offFree: 0.45, offTip: [-1, 0, 0.3], offEdge: [0.3, 0, 1], curlL: 0.15 };
  return hand === 'R' ? { tip: T, edge: E, mainFree: 0, curlR: curl } : { offTip: T, offEdge: E, offFree: 0, curlL: curl }; };
/** right forearm over the raised knee, the hand hangs; left hand in the lap */
const rest: Key = { mainFree: 0.95, curlR: 0.38, elbowR: /*elbowR*/ 66.8 /*end*/, shrugR: -4, offFree: 0.9, curlL: 0.34, elbowL: 6, shrugL: -6 };
const legs: Key = { footR: [-0.165, 0.13, 0, -8, 0], footL: [0.235, 0.40, 0, 24, -34], kneeR: -6, kneeL: 16 };
export const seat: Key = { hips: [-0.015, -0.828, -0.375], hipsR: [3, -14, -2], torso: [-3, 30, 1.5], head: [-3, 36, 1], look: 0.12, attach: 0, breath: 0.9, ...legs, ...rest };
const hands = (s: string, clip: string): [number, Key][] => (HANDS[s]?.[clip] ?? []).map(r => [r[0], { main: [r[1], r[2], r[3]], off: [r[4], r[5], r[6]] }]);
const clip = (s: string, name: string, keys: [number, Key][]) => [...keys, ...hands(s, name)].sort((a, b) => a[0] - b[0]);

/** the way up starts slowly: the hand has to find the iron on the ground before the body goes */
export const rise = (t: number) => t < 0.34 ? t * 1.6 : t + 0.204;
const risen = (keys: [number, Key][]): [number, Key][] => keys.map(([t, k]) => [rise(t), k]);

export const FIRE: ClipBook = {
  sitDown: s => ({ stance: 'current', lead: { hips: 0, torso: 0, head: -0.05 }, hold: down(s, 1.24), keys: clip(s, 'sitDown', [
    // he looks where he is going to sit, and stops
    [0.30, { hips: [0.030, -0.035, 0.02], hipsR: [-4, 4, 1], torso: [-6, 16, -1], head: [-16, 34, 0], look: 0, attach: s === 'gs' ? 1 : 0 }],
    [0.10, { footR: STANCES[s as 'none'].idle.footR }], [0.31, { footR: [-0.140, 0.055, 0.055, -12, 6] }], [0.52, { footR: legs.footR }],
    [0.62, { hips: [-0.045, -0.13, 0.03], hipsR: [-3, 14, -2], torso: [-6, 30, 1], head: [-14, 38, 0], attach: 0, footL: [0.150, 0.03, 0, 14, 0], footR: legs.footR }],
    [0.98, { hips: [-0.040, -0.44, -0.05], hipsR: [-2, 32, -2], torso: [-6, 52, 2], head: [-6, 40, 0], footL: [0.165, 0.03, 0, 16, 16], kneeR: 4, kneeL: 10, ...grip(s, 'R'), ...grip(s, 'L'), shrugR: 2, shrugL: 2 }],
    [1.24, { hips: [-0.022, -0.665, -0.19], hipsR: [0, 22, -1], torso: [-4, 50, 1], head: [-3, 40, 0], ...grip(s, 'R'), ...grip(s, 'L'), footL: [0.172, 0.04, 0, 18, 14] }],
    // the seat arrives, the trunk goes on for a moment
    [1.34, { footL: [0.173, 0.045, 0.026, 19, 12] }],
    [1.47, { hips: [-0.010, -0.838, -0.360], hipsR: [2, -4, 0], torso: [-3, 38, 0], head: [-2, 36, 0], elbowR: 0, ...grip(s, 'R', 0.5), ...grip(s, 'L', 0.4), footL: [0.180, 0.10, 0.034, 20, -6] }],
    [1.66, { hips: [-0.012, -0.822, -0.375], hipsR: [3, -10, -1], torso: [-3, 42, 1], head: [-2, 42, 0], elbowR: 6, mainFree: 0.8, curlR: 0.3, offFree: 0.8, curlL: 0.25, footL: [0.215, 0.27, 0.036, 22, -26] }],
    [1.98, { ...seat, torso: [-3, 34, 1], head: [-3, 40, 0] }],
    // and the breath goes out of him
    [2.25, { torso: [-3, 27, 1], head: [-3, 32, 0], shrugR: 0, shrugL: -1 }], [2.70, { ...seat }]]) }),
  sitIdle: s => ({ stance: 'current', from: false, hold: down(s, 0), keys: clip(s, 'sitIdle', [[0, { ...seat }], [1.7, { torso: [-3.1, 29.8, 1.4], head: [-3.6, 35.7, 1.2] }], [3.3, { torso: [-2.9, 30.2, 1.6], head: [-2.4, 36.3, 0.8] }]]) }),
  standUp: s => ({ stance: 'current', to: true, from: false, lead: { hips: 0, torso: 0, head: -0.08 }, hold: [...down(s, 0)!, ...up(s, rise(0.34))!], keys: clip(s, 'standUp', risen([
    [0, { ...seat }],
    [0.32, { hips: [-0.020, -0.826, -0.345], hipsR: [2, 4, -2], torso: [-4, 44, 1], head: [-3, 40, 0], elbowR: 14, ...grip(s, 'R'), ...grip(s, 'L'), footL: [0.200, 0.12, 0.055, 20, -10], kneeL: 2 }],
    [0.56, { hips: [-0.050, -0.735, -0.190], hipsR: [0, 28, -3], torso: [-4, 60, 2], head: [-3, 44, 0], ...grip(s, 'R'), ...grip(s, 'L'), elbowR: 8, elbowL: 0, footL: [0.170, -0.16, 0, 18, 30], kneeL: 2 }],
    [0.82, { hips: [-0.070, -0.52, -0.010], hipsR: [0, 36, -3], torso: [-4, 62, 2], head: [-2, 42, 0], ...(s === 'gs' ? grip(s, 'R', 0.95, [-0.36, -0.12, -0.92], [-0.5, -0.8, 0.3]) : grip(s, 'R', 0.95, [-0.34, -0.16, 0.93], [-0.6, -0.7, -0.35])), ...(s === 'sns' ? grip(s, 'L', 0.95, [-0.1, 0.55, 0.85], [0.7, -0.6, 0.45]) : s === 'tb' ? grip(s, 'L', 0.95, [0.1, -0.15, 0.98], [0.5, -0.85, -0.2]) : { offFree: 0.7, curlL: 0.3 }), footL: [0.160, -0.16, 0, 16, 34] }],
    [0.86, { footL: [0.160, -0.16, 0.004, 16, 34] }], [0.96, { footL: [0.155, -0.145, 0.045, 15, 32] }],
    [1.12, { hips: [-0.066, -0.25, 0.060], hipsR: [-2, 24, -3], torso: [-5, 46, 3], head: [-2, 34, 0], footL: [0.146, -0.08, 0.055, 14, 20], footR: legs.footR, look: 0.3, shrugR: 0, shrugL: 0 }],
    [1.40, { footL: STANCES[s as 'none'].idle.footL, footR: legs.footR }], [1.62, { footR: [-0.135, 0.05, 0.05, -16, 10] }], [1.82, { footR: STANCES[s as 'none'].idle.footR }],
    [1.45, { hips: [0.030, -0.080, 0.062], hipsR: [-4, 8, 1], torso: [-6, 22, 3], head: [-2, 24, 0], mainFree: s === 'none' ? 0.8 : 0, offFree: s === 'none' ? 0.8 : 0, ...(s === 'gs' ? { attach: 0.4 } : {}) }]])) }),
};
