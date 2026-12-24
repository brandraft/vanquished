// Carry poses per stance. idle = standing guard, run = free running carry, block = guard raised. Unnamed groups fall back to `base`.
import { applyKey, newPose, type Key, type Pose } from './pose.ts';
export type StanceName = 'none' | 'sns' | 'gs' | 'tb' | 'p1' | 'p2' | 'banner';
/** swing = how much each hand moves with the stride [main, off]; width/crouch of the gait; weight = boss heaviness */
export interface Stance { idle: Key; walk?: Key; run: Key; block?: Key; swing: [number, number]; twin?: boolean; weight: number; /** the pole is walked with: planted beside him, pushed off, swung forward */ staff?: boolean }
// The player's stands are written by tools/motion-player/posture-bake.mjs from intent/stand.mjs, where they are described in human terms. Do not edit the numbers here.
/** what a stance does not name; the boss and the banner stand on these numbers */
const base: Key = {
  hips: [0.022, -0.032, -0.012], hipsR: [-7, 3, 2.5], torso: [4, 10, -3], head: [2, 13, 2],
  main: [-0.26, -0.59, -0.035], tip: [0.15, -0.15, 1], edge: [0, -1, -0.1], off: [0.235, -0.55, 0.084], offTip: [-0.15, -0.15, 1], offEdge: [0, -1, -0.1],
  mainFree: 0.6, offFree: 0.6, attach: 0, curlR: 0.42, curlL: 0.38, look: 0.8, footL: [0.115, 0.05, 0, 9, 0], footR: [-0.12, -0.05, 0, -17, 0],
};
const none: Key = /*none.idle*/ {hips: [-0.03, -0.01, 0.052], hipsR: [-6, -2, -3.5], torso: [3, 7, 3], head: [5, 20, -2], mainFree: 0.85, offFree: 0.85, attach: 0, curlR: 0.5, curlL: 0.42, look: 0.8, footL: [0.118, 0.056, 0, 18, 0], footR: [-0.092, -0.015, 0, -13, 0], main: [-0.233, -0.76, 0.037], elbowR: -11, shrugR: -9, tip: [0.38, -0.38, 0.84], edge: [-0.3, -0.91, -0.27], off: [0.175, -0.691, 0.127], elbowL: -10, shrugL: -7, offTip: [-0.46, -0.15, 0.88], offEdge: [0.21, -0.98, -0.06]} /*end*/;
export const STANCES: Record<StanceName, Stance> = {
  none: { idle: none, walk: /*none.walk*/ {hips: [0, -0.004, 0], hipsR: [0, 2, 0], torso: [0, 5.5, 0], head: [0, 19, 0], mainFree: 0.85, offFree: 0.85, attach: 0, curlR: 0.5, curlL: 0.42, look: 0.8, main: [-0.235, -0.766, 0.019], elbowR: -20, shrugR: -9, tip: [0.33, -0.4, 0.85], edge: [-0.29, -0.9, -0.31], off: [0.199, -0.749, 0.049], elbowL: -17, shrugL: -8, offTip: [-0.43, -0.34, 0.84], offEdge: [0.28, -0.93, -0.23]} /*end*/,
    run: /*none.run*/ {hips: [0, -0.03, 0.01], hipsR: [0, 8, 0], torso: [1, 12, 0], head: [0, 5, 0], mainFree: 0.85, offFree: 0.85, attach: 0, curlR: 0.7, curlL: 0.7, look: 0.8, main: [-0.217, -0.483, 0.166], elbowR: -15, shrugR: -6, tip: [0.55, 0.53, 0.64], edge: [-0.14, -0.7, 0.7], off: [0.188, -0.462, 0.173], elbowL: -15, shrugL: -6, offTip: [-0.62, 0.55, 0.56], offEdge: [0.12, -0.64, 0.76]} /*end*/, swing: [0.188, 0.152], weight: 0.2 },
  sns: {
    // Left leg and shield take the first impact. Keep the sword elbow
    // clear of the hip so the point can come straight up into the cut.
    idle: /*sns.idle*/ {hips: [-0.03, -0.01, 0.05], hipsR: [-13, -1, -3], torso: [-4, 7, 2.5], head: [1, 15, -1.5], mainFree: 0, offFree: 0, attach: 0, curlR: 0.92, curlL: 0.93, footL: [0.13, 0.084, 0, 12, 0], footR: [-0.112, -0.04, 0, -26, 0], main: [-0.282, -0.739, 0.006], elbowR: -15, shrugR: -9, tip: [-0.32, -0.66, 0.68], edge: [0.15, -0.74, -0.65], off: [0.097, -0.462, 0.374], elbowL: -22, shrugL: -5, offTip: [-0.1, 1, 0.16], offEdge: [0.74, 0.02, 0.68]} /*end*/,
    walk: /*sns.walk*/ {hips: [0, -0.005, 0], hipsR: [-3, 3, 0], torso: [3, 6, 0], head: [0, 16, 0], mainFree: 0, offFree: 0, attach: 0, curlR: 0.92, curlL: 0.93, main: [-0.269, -0.743, 0.047], elbowR: -14, shrugR: -9, tip: [-0.31, -0.65, 0.69], edge: [0.19, -0.76, -0.62], off: [0.131, -0.475, 0.325], elbowL: -20, shrugL: -5, offTip: [-0.1, 1, 0.16], offEdge: [0.8, 0.02, 0.6]} /*end*/,
    run: /*sns.run*/ {hips: [0, -0.034, 0.012], hipsR: [-4, 9, 0], torso: [-6, 16, 1.5], head: [0, 2, 0], mainFree: 0, offFree: 0, attach: 0, curlR: 0.92, curlL: 0.93, main: [-0.277, -0.687, -0.05], elbowR: 12, shrugR: -7, tip: [-0.65, -0.51, 0.56], edge: [0.41, -0.86, -0.31], off: [0.059, -0.397, 0.401], elbowL: -1, shrugL: -4, offTip: [-0.2, 1, 0.2], offEdge: [0.88, 0.12, 0.46]} /*end*/,
    block: { hips: [0.032, -0.072, 0.013], hipsR: [-16, 8, -3.5], torso: [-28, 15, 5], head: [-1, 2, -1], main: [-0.38, -0.336, 0.051], tip: [-0.31, -0.15, 0.96], edge: [0.18, -1, -0.15], off: [0.016, -0.085, 0.434], offTip: [-0.08, 1, 0.1], offEdge: [0.12, -0.01, 1], shrugL: 9, elbowL: 11 },
    swing: [0.084, 0.059], weight: 0.35,
  },
  gs: {
    // Tail guard: both hands at the right hip, the blade hangs back and down behind him where its weight wants to be.
    // Left leg and left shoulder lead, so that the whole body is already wound for the first cut.
    idle: /*gs.idle*/ {attach: 1, elbowL: 4, shrugL: -2, hips: [-0.03, -0.009, 0.056], hipsR: [-22, -1, -3], torso: [-16, 7, 4], head: [-1, 13, -2.5], mainFree: 0, offFree: 0, curlR: 0.98, curlL: 0.98, footL: [0.132, 0.098, 0, 10, 0], footR: [-0.118, -0.042, 0, -30, 0], main: [-0.321, -0.707, -0.025], elbowR: 9, shrugR: -8, tip: [-0.38, -0.39, -0.84], edge: [-0.25, -0.89, 0.38], off: [-0.18, -0.45, 0.16], offTip: [-0.38, -0.39, -0.84], offEdge: [-0.25, -0.89, 0.38]} /*end*/,
    walk: /*gs.walk*/ {hips: [0, -0.006, 0], hipsR: [-7, 3, 0], torso: [-9, 7, 0], head: [0, 14, 0], mainFree: 0, offFree: 0, curlR: 0.98, curlL: 0.98, attach: 1, elbowL: 4, shrugL: -2, main: [-0.331, -0.687, -0.001], elbowR: -1, shrugR: -8, tip: [-0.4, -0.33, -0.86], edge: [-0.25, -0.91, 0.34], off: [-0.18, -0.45, 0.16], offTip: [-0.4, -0.33, -0.86], offEdge: [-0.25, -0.91, 0.34]} /*end*/,
    run: /*gs.run*/ {hips: [0, -0.05, 0.016], hipsR: [-11, 11, 0], torso: [-21, 19, 3], head: [0, 2, -1], mainFree: 0, offFree: 0, curlR: 0.98, curlL: 0.98, attach: 1, elbowL: 4, shrugL: -2, main: [-0.307, -0.662, -0.069], elbowR: 19, shrugR: -6, tip: [-0.43, -0.24, -0.87], edge: [-0.28, -0.93, 0.3], off: [-0.18, -0.45, 0.16], offTip: [-0.43, -0.24, -0.87], offEdge: [-0.28, -0.93, 0.3]} /*end*/,
    block: { hips: [0.033, -0.084, 0.013], hipsR: [-28, 8, -3.5], torso: [-12, 16, 4], head: [-1, 2, -2], main: [-0.2, 0.001, 0.437], tip: [-0.9, 0.43, 0.06], edge: [0.39, 0.3, 0.87], elbowR: 34, shrugL: 8, shrugR: 4, elbowL: 12 },
    swing: [0.033, 0], weight: 0.6,
  },
  tb: {
    // Show the space between the knives. The forward blade threatens
    // the centre while the other hand is already behind the belt.
    idle: /*tb.idle*/ {hips: [-0.03, -0.01, 0.05], hipsR: [-11, -1, -3], torso: [-7, 8, 3], head: [2, 15, -2], mainFree: 0, offFree: 0, attach: 0, curlR: 0.93, curlL: 0.93, footL: [0.13, 0.082, 0, 14, 0], footR: [-0.11, -0.04, 0, -26, 0], main: [-0.285, -0.752, -0.049], elbowR: -19, shrugR: -9, tip: [-0.34, -0.73, 0.59], edge: [0.17, -0.67, -0.73], off: [0.165, -0.675, 0.186], elbowL: 7, shrugL: -6, offTip: [0.08, -0.62, 0.78], offEdge: [-0.32, -0.76, -0.57]} /*end*/,
    walk: /*tb.walk*/ {hips: [0, -0.005, 0], hipsR: [-2, 3, 0], torso: [1, 6, 0], head: [0, 16, 0], mainFree: 0, offFree: 0, attach: 0, curlR: 0.93, curlL: 0.93, main: [-0.288, -0.748, 0.019], elbowR: -17, shrugR: -9, tip: [-0.35, -0.69, 0.64], edge: [0.2, -0.72, -0.66], off: [0.206, -0.694, 0.112], elbowL: -9, shrugL: -7, offTip: [-0.24, -0.46, 0.86], offEdge: [0.25, -0.88, -0.4]} /*end*/,
    run: /*tb.run*/ {hips: [0, -0.038, 0.012], hipsR: [-3, 10, 0], torso: [-4, 18, 1], head: [0, 2, 0], mainFree: 0, offFree: 0, attach: 0, curlR: 0.93, curlL: 0.93, main: [-0.308, -0.684, -0.086], elbowR: 10, shrugR: -7, tip: [-0.67, -0.52, 0.52], edge: [0.36, -0.85, -0.37], off: [0.212, -0.605, 0.156], elbowL: 0, shrugL: -6, offTip: [0.32, -0.16, 0.93], offEdge: [-0.35, -0.93, -0.04]} /*end*/,
    block: { hips: [0.045, -0.086, 0.018], hipsR: [-24, 9, -4.5], torso: [-9, 16, 2], head: [-1, 2, -1], main: [-0.081, -0.081, 0.412], tip: [0.72, 0.62, 0.2], edge: [-0.3, 0.1, 1], off: [0.059, -0.095, 0.303], offTip: [-0.72, 0.62, 0.2], offEdge: [0.3, 0.1, 1], shrugL: 5, shrugR: 3, elbowL: 8, elbowR: 13 },
    twin: true, swing: [0.111, 0.099], weight: 0.15,
  },
  p1: {
    idle: { hips: [-0.052, -0.055, -0.015], hipsR: [-20, 4, 3], torso: [-7, 14, -11], head: [-2, 6, 1], shrugL: -9, main: [-0.425, -0.25, 0.21], tip: [-0.049, 1, 0.018], edge: [0.65, 0, 0.8], off: [0.30, -0.58, 0.16], offTip: [0, 0.2, 1], offEdge: [0.1, -1, 0.3],
      mainFree: 0, offFree: 0.35, curlR: 0.95, curlL: 0.45, attach: 0, footL: [0.14, 0.19, 0, 10, 0], footR: [-0.15, -0.17, 0, -36, 0] },
    walk: { hipsR: [-24, 3, 0], torso: [-40, 8, -12], shrugR: 21, main: [-0.51, -0.29, 0.28], tip: [0.04, 1, 0.08], edge: [0.8, 0, 0.6] },
    run: { hipsR: [-8, 6, 0], torso: [-32, 17, -11], shrugR: 10, main: [-0.52, -0.32, 0.27], tip: [0.035, 0.95, 0.26], edge: [0, -0.8, 0.5], attach: 0 },
    swing: [0.03, 0.12], weight: 1, staff: true,
  },
  p2: {
    idle: { hips: [0.062, -0.15, -0.03], hipsR: [-20, 15, -3], torso: [-32, 38, -16], head: [-2, 6, 0], shrugL: -9, elbowR: 25, main: [-0.505, -0.535, 0.21], tip: [-0.51, -0.37, -0.78], edge: [-0.3, -0.75, 0.4], off: [0.28, -0.57, 0.22], offTip: [-0.2, 0.2, 1], offEdge: [0.1, -1, 0.5],
      mainFree: 0, offFree: 0.35, curlR: 0.95, curlL: 0.32, attach: 0, footL: [0.15, 0.25, 0, 8, 0], footR: [-0.17, -0.20, 0, -44, 0] },
    walk: { hipsR: [-14, 17, 0], torso: [-20, 40, -13], head: [0, 5, 0] },
    run: { hips: [0, -0.14, 0.03], hipsR: [-8, 22, 0], torso: [-14, 47, -15], shrugL: -14, head: [0, 5, 0], main: [-0.51, -0.47, 0.225], tip: [-0.53, -0.39, -0.80], edge: [-0.3, -0.75, 0.4] },
    swing: [0.04, 0.19], weight: 0.9,
  },
  banner: { idle: { ...base, main: [-0.25, -0.16, 0.19], tip: [0.03, 1, 0.05], edge: [0, 0, 1], mainFree: 0, curlR: 0.95 }, run: { main: [-0.25, -0.16, 0.2], tip: [0.05, 1, 0.12], edge: [0, 0, 1], torso: [0, 8, 0] }, swing: [0.02, 0.14], weight: 0.4, staff: true },
};
export interface CompiledStance { idle: Pose; walk: Pose; run: Pose; block: Pose; def: Stance }
export function compileStance(s: StanceName): CompiledStance {
  const d = STANCES[s], idle = applyKey(applyKey(newPose(), base), d.idle), walk = applyKey(idle.slice(), d.walk ?? {}), run = applyKey(idle.slice(), d.run), block = applyKey(idle.slice(), d.block ?? {});
  return { idle, walk, run, block, def: d };
}
