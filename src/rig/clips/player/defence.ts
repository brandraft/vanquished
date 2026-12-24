// Guard, parry, hit reactions, drink, death. Functions of the worn stance where the hands matter.
import type { ClipBook, ClipDef } from '../../clip.ts';
import type { Key } from '../../pose.ts';

const guardHands = (s: string, back: number, down: number, twist: number): Key => (
  s === 'gs' ? { main: [-0.15, 0.01 - down, 0.42 - back], tip: [-0.91, 0.36 - twist * 0.8, 0.13 - twist], edge: [0.26, 0.3, 1] }
  : s === 'tb' ? { main: [-0.06, -0.10 - down, 0.36 - back], tip: [0.72, 0.62, 0.2 - twist], edge: [-0.3, 0.1, 1], off: [0.08, -0.12 - down, 0.32 - back], offTip: [-0.72, 0.62, 0.2 - twist], offEdge: [0.3, 0.1, 1] }
  : { off: [0.005 + back * 0.1, -0.10 - down, 0.37 - back], offTip: [0.03 + twist * 0.5, 1, 0.06 - twist], offEdge: [0.05 + twist, 0.02 + twist * 0.6, 1], main: [-0.32, -0.36, -0.02 - back * 0.5] });
const armsOut = (s: string, k: number): Key => ({ // weapons thrown wide by a blow
  main: [-0.36 - 0.06 * k, -0.28 + 0.12 * k, 0.10 + 0.05 * k], tip: [-0.6, 0.25, 0.75], edge: [0, -1, 0.3],
  ...(s === 'gs' ? { attach: 1 - k } : {}), off: [0.38 + 0.05 * k, -0.26 + 0.14 * k, 0.14], offTip: s === 'sns' ? [0.3, 0.9, 0.2] : [0.6, 0.25, 0.75], offEdge: s === 'sns' ? [1, 0.2, 0.1] : [0, -1, 0.3] });
/** tip slope that keeps a blade of this stance above ground when the hands hang low */
const dip = (s: string) => (s === 'gs' ? -0.16 : -0.34);
const rest = (s: string): Key => ({ attach: s === 'gs' ? 1 : 0 });
const kneelFeet: Key = { footL: [0.13, -0.40, 0, 4, 84], footR: [-0.14, -0.44, 0, -8, 84] };

const drink = (empty: boolean) => (s: string): ClipDef => {
  const sh = s === 'sns', E = (back: [number, number, number], fing: [number, number, number]) => (sh ? back : fing), w = s === 'tb' ? 'bladeL' : null;
  return { stance: 'current', upper: true, to: true, fade: 0.105, hold: [...(w ? [[0.12, w, 'hidden'] as const] : []), [0.16, 'flask', 'L'], [empty ? 1.05 : 1.36, 'flask', 'hidden'], ...(w ? [[empty ? 1.06 : 1.38, w, 'L'] as const] : [])] as ClipDef['hold'], keys: [
    // Stay off the greatsword until the bottle is back on the belt.
    [empty ? 1.06 : 1.38, { attach: 0 }],
    // reaches to the belt
    [0.18, { hips: [0.046, -0.066, 0.014], hipsR: [-8, 6, -2], torso: [9, 17, -6], head: [16, 20, 0], look: 0.2, attach: 0, offFree: 0, main: [-0.437, -0.359, 0.207], elbowR: s === 'gs' ? 56 : 0, tip: [s === 'gs' ? -0.46 : -0.19, -0.36, 1], edge: [0, -1, -0.2], off: [0.22, -0.46, 0.02], offTip: [0.1, 0.7, 0.7], offEdge: E([1, 0.1, 0], [-0.2, -1, 0.5]), curlL: 0.7 }],
    [0.27, { head: [12, 18, 2], off: [0.26, -0.40, 0.14], curlL: 0.96, elbowL: 8 }],
    [0.42, { hips: [0.016, -0.048, -0.018], torso: [16, 4, -4], head: [25, 10, 0], off: [0.16, -0.041, 0.392], offTip: [-0.1, 0.95, -0.25], offEdge: E([0.6, 0.2, 1], [-1, 0, 0.3]), elbowL: 12 }],
    [0.509, { off: [0.184, 0.09, 0.302], offTip: [-0.42, 0.83, -0.48], head: [36, 8, 0] }],
    ...(empty ? [ // tips it, nothing comes, looks at it, lowers it
      [0.58, { torso: [-6, -4, 3], head: [0, -12, 0], look: 0, off: [0.07, 0.14, 0.22], offTip: sh ? [-0.45, 0.6, -0.8] : [-0.1, 0.1, -1], offEdge: E([1, 0.35, 0.45], [-1, 0.1, 0.1]) }],
      [0.70, { off: [0.07, 0.17, 0.21], offTip: sh ? [-0.45, 0.35, -1] : [-0.1, -0.35, -1], head: [0, -16, 0] }],
      [0.86, { torso: [4, 12, 0], head: [12, 24, 4], look: 0.3, off: [0.14, -0.14, 0.30], offTip: [0.2, 0.9, 0.2], offEdge: E([0.6, 0.2, 1], [-1, 0, 0.3]) }],
      [1.05, { torso: [6, 11, -3], head: [10, 16, 0], off: [0.304, -0.40, 0.128], elbowL: 0 }],
    ] as [number, Key][] : [
      [0.62, { torso: [27, -5, -4], head: [46, -14, -6], look: 0, off: [0.174, 0.14, 0.125], offTip: [-0.72, 0.35, -0.68], offEdge: E([1, 0.35, 0.45], [-1, 0.1, 0.1]), shrugL: 6 }],
      [0.80, { hips: [-0.044, -0.041, -0.05], hipsR: [9, 0, 3], torso: [34, -13, -4], head: [54, -35, -6], off: [0.158, 0.196, 0.106], offTip: [-0.83, -0.12, -0.62] }],
      [0.925, { head: [52, -29, -7], shrugL: 4, off: [0.161, 0.184, 0.111] }],
      [1.02, { hips: [-0.038, -0.055, -0.04], torso: [32, -10, -3], head: [51, -33, -5], off: [0.157, 0.196, 0.106], offTip: [-0.85, -0.19, -0.62] }],
      [1.111, { main: [-0.411, -0.332, 0.265], tip: [s === 'gs' ? -0.46 : -0.19, -0.32, 1], head: [34, 4, -2], off: [0.263, 0.094, 0.21], elbowL: 18 }],
      [1.20, { torso: [12, 8, 0], head: [2, 12, 0], off: [0.18, -0.12, 0.30], offTip: [0.1, 0.9, 0.2], offEdge: E([0.8, 0.2, 0.8], [-1, 0, 0.4]), shrugL: 0 }],
      [1.40, { hips: [0.021, -0.076, 0.013], torso: [4, 10, -2], head: [2, 8, 0], look: 1, off: [0.304, -0.40, 0.128], elbowL: 0 }],
    ] as [number, Key][]),
  ] };
};

export const DEFENCE: ClipBook = {
  blockHit: s => ({ stance: 'current', guard: true, to: true, fade: 0.04, lead: { hips: 0, torso: 0, head: 0 }, keys: [
    [0.06, { hips: [0, -0.14, -0.06], hipsR: [-34, 2, 0], torso: [-36, 3, 4], head: [-4, 12, 0], ...guardHands(s, 0.12, 0.02, 0.16), shrugL: 12, shrugR: 8 }],
    [0.17, { hips: [0, -0.17, -0.04], hipsR: [-32, 10, 0], torso: [-29, 19, 2], head: [0, 9, 0], ...guardHands(s, 0.04, 0.05, 0.05) }],
  ], feet: { R: [[0.02, 0.15, -0.14, -0.78, -48, 0.03]], L: [[0.12, 0.30, 0.10, -0.40, 6, 0.03]] } }),
  blockHeavy: s => ({ stance: 'current', guard: true, to: true, fade: 0.04, lead: { hips: 0, torso: 0, head: 0 }, keys: [
    [0.07, { hips: [0, -0.16, -0.12], hipsR: [-38, -6, 0], torso: [-44, -10, 8], head: [-6, 10, 4], ...guardHands(s, 0.16, s === 'sns' ? -0.037 : 0, 0.32), shrugL: 14, shrugR: 10 }],
    [0.24, { hips: [0, -0.27, -0.06], hipsR: [-34, 14, 0], torso: [-28, 33, 0], head: [2, 14, 0], ...guardHands(s, 0.05, s === 'sns' ? -0.021 : 0.14, 0.1) }],
    [0.40, { hips: [0, -0.24, -0.02], hipsR: [-32, 13, 0], torso: [-26, 29, 1], ...guardHands(s, 0.03, s === 'sns' ? 0.041 : 0.10, 0.05), shrugL: 6, shrugR: 0 }],
  ], feet: { R: [[0.02, 0.20, -0.16, -1.68, -50, 0.03], [0.44, 0.66, -0.13, -1.78, -44, 0.04]], L: [[0.08, 0.32, 0.12, -1.36, 6, 0.03]], heelL: [[0, 0], [0.1, -12], [0.3, 0]] } }),
  guardBreak: s => ({ stance: 'current', guard: true, to: true, fade: 0.05, lead: { hips: 0, torso: 0, head: 0 }, keys: [
    [0.09, { hips: [0.02, -0.08, -0.18], hipsR: [-16, -16, 0], torso: [18, -34, -10], head: [-4, -22, 0], ...armsOut(s, 1), look: 0.4 }],
    [0.28, { hips: [0.03, -0.18, -0.10], hipsR: [-6, 6, 0], torso: [26, 6, -10], head: [14, 24, -6], ...armsOut(s, 0.6), off: [0.44, -0.30, 0.02] }],
    [0.52, { hips: [0.02, -0.26, 0.0], hipsR: [-14, 18, 0], torso: [6, 46, -4], head: [4, 44, 4], main: [-0.405, -0.367, 0.243], attach: 0, tip: [-0.2, dip(s), 0.95], edge: [0, -1, -0.2], off: [0.424, -0.37, 0.188] }],
    [0.88, { hips: [0.0, -0.25, 0.0], hipsR: [-18, 17, 0], torso: [-2, 44, -2], head: [0, 34, 2], main: [-0.433, -0.23, 0.311], attach: 0, off: [0.44, -0.303, 0.245] }],
    [1.18, { hips: [0, -0.13, 0], hipsR: [-24, 8, 0], torso: [-14, 18, 0], head: [0, 9, 0], look: 1, ...rest(s) }],
  ], feet: { R: [[0.02, 0.22, -0.16, -1.05, -50, 0.05], [0.95, 1.18, -0.13, -1.28, -44, 0.04]], L: [[0.12, 0.38, 0.16, -0.86, 16, 0.06]] } }),
  // the shield (or, without one, the forearm guard) is thrown across: small coil, violent hip turn, long open recovery
  parry: s => ({ stance: 'current', to: true, fade: 0.05, lead: { hips: 0.03, torso: 0.015 }, keys: [
    [0.09, { hips: [0.0, -0.10, -0.02], hipsR: [-38, 4, 1], torso: [-46, 8, 3], head: [-4, 6, 0], main: [-0.355, -0.294, -0.046], tip: [-0.1, 0.05, 1], edge: [0, -1, 0], attach: 0, off: [-0.052, -0.148, 0.376], offTip: s === 'sns' ? [0.35, 1, 0.15] : [-0.7, 0.7, 0.3], offEdge: s === 'sns' ? [-0.45, 0.1, 1] : [0.2, 0.3, 1] }],
    [0.19, { hips: [0.02, -0.11, 0.08], hipsR: [-4, 6, -1], torso: [-4, 9, -1], main: [-0.36, -0.38, -0.12], tip: [-0.3, -0.1, 0.95], edge: [0, -1, 0], off: [0.16, -0.02, 0.46], offTip: s === 'sns' ? [-0.12, 1, 0.1] : [-0.2, 0.9, 0.4], offEdge: s === 'sns' ? [0.35, 0.1, 1] : [1, 0.1, 0.3] }],
    [0.29, { hips: [0.04, -0.11, 0.12], hipsR: [14, 5, -3], torso: [30, 4, -7], head: [4, 5, 0], main: [-0.38, -0.36, -0.16], off: [0.44, 0.06, 0.28], offTip: s === 'sns' ? [-0.3, 1, 0] : [0.4, 0.9, 0.2], offEdge: s === 'sns' ? [1, 0.25, 0.25] : [0.8, 0, -0.5], shrugL: 8 }],
    [0.44, { hipsR: [18, 5, -3], torso: [37, 3, -8], off: [0.48, 0.04, 0.16], offTip: s === 'sns' ? [-0.3, 1, 0.1] : [0.5, 0.8, 0], offEdge: s === 'sns' ? [1, 0.25, -0.1] : [0.6, 0, -0.8] }],
    [0.62, { hips: [0.03, -0.10, 0.08], hipsR: [12, 5, -2], torso: [26, 6, -5], main: [-0.401, -0.292, 0.036], off: [0.42, -0.12, 0.18], shrugL: 0 }],
    [0.86, { hipsR: [-16, 4, 0], torso: [-8, 8, 0], ...rest(s) }],
  ], feet: { L: [[0.08, 0.24, 0.13, 0.36, 12, 0.05], [0.70, 0.92, 0.10, 0.20, 6, 0.04]] } }),
  hitLight: s => ({ stance: 'current', to: true, fade: 0.035, lead: { hips: 0, torso: 0, head: -0.03 }, keys: [
    [0.10, { hips: [-0.03, -0.09, -0.11], hipsR: [-6, -8, 3], torso: [30, -20, -11], head: [-4, 20, 12], look: 0.2, main: [-0.398, -0.227, 0.211], tip: [-0.1, 0.1, 1], edge: [0, -1, 0.1], off: s === 'gs' ? [0.05, -0.45, 0.1] : [0.32, -0.26, 0.20], shrugL: 7, shrugR: -4 }],
    [0.20, { hips: [0, -0.19, -0.04], hipsR: [-14, 14, 0], torso: [8, 33, -4], head: [6, 38, -4], main: [-0.37, -0.287, 0.267] }],
    [0.36, { hips: [0, -0.10, 0], hipsR: [-20, 7, 0], torso: [-8, 14, 0], head: [-2, 9, 0], look: 1, shrugL: 0, shrugR: 0 }],
  ], feet: { R: [[0.02, 0.17, -0.15, -0.74, -46, 0.05]], L: [[0.16, 0.36, 0.10, -0.35, 6, 0.05]] } }),
  hitHeavy: s => ({ stance: 'current', to: true, fade: 0.035, lead: { hips: 0, torso: 0, head: -0.05 }, keys: [
    [0.12, { hips: [0, -0.05, -0.06], hipsR: [2, -4, 2], torso: [9, 6, -3], head: [4, 15, 4], look: 0, ...armsOut(s, 1), shrugL: 9, shrugR: -3 }],
    [0.15, { hips: [0, -0.09, -0.08], hipsR: [6, -10, 3], torso: [12, -8, -7], head: [24, -4, -8], ...armsOut(s, 1.1) }],
    [0.31, { hips: [0.03, -0.26, -0.10], hipsR: [-2, 10, 0], torso: [26, 18, -8], head: [24, 44, -10], ...armsOut(s, 0.4), attach: 0 }],
    [0.50, { hips: [0.03, -0.38, 0.03], hipsR: [-14, 28, -2], torso: [0, 64, -3], head: [6, 62, 0], main: [-0.434, -0.305, 0.25], tip: [0.0, dip(s), 0.95], edge: [0, -1, -0.2], off: [0.415, -0.287, 0.26], attach: 0, shrugL: 0, shrugR: 0 }],
    [0.66, { hips: [0.01, -0.27, 0.02], hipsR: [-18, 19, 0], torso: [-6, 42, 0], head: [0, 28, 0], look: 0.6 }],
    [0.86, { hips: [0, -0.12, 0], hipsR: [-22, 8, 0], torso: [-14, 16, 0], head: [-2, 8, 0], look: 1, ...rest(s) }],
  ], feet: { R: [[0.02, 0.286, -0.205, -1.982, -40, 0.145], [0.48, 0.70, -0.14, -2.26, -44, 0.06]], L: [[0.108, 0.449, 0.154, -1.61, 10, 0.16]] } }),
  // Land across the back plate. Catch on the right heel, roll over the sword elbow and drive up from the left boot.
  knockdown: s => ({ stance: 'current', to: true, fade: 0.04, lead: { hips: 0, torso: 0, head: -0.04 }, freeUntil: 1.46, keys: [
    [0.12, { hips: [0, -0.13, -0.10], hipsR: [0, 10, 0], torso: [16, 26, -4], head: [0, 40, 0], look: 0, tumble: -28, ground: 0, breath: 0, ...armsOut(s, 0.9), main: [-0.34, -0.10, 0.34], footL: [0.12, 0.10, 0.12, 6, 20], footR: [-0.13, 0.02, 0.06, -20, 30] }],
    [0.30, { hips: [0, -0.28, 0.0], hipsR: [0, 22, 0], torso: [10, 34, -2], head: [0, 46, 0], tumble: -66, main: [-0.36, 0.06, 0.32], tip: [-0.8, 0.2, 0.5], footL: [0.13, 0.40, 0.04, 6, 10], footR: [-0.14, 0.28, 0.0, -14, 25] }],
    [0.46, { hips: [0, -0.08, 0.0], hipsR: [0, 10, 0], torso: [4, 14, 0], head: [0, 34, 0], tumble: -86, ground: 1, mainRoot: 0, main: s === 'gs' ? [-0.57, -0.136, 0.078] : [-0.44, -0.12, 0.06], tip: s === 'gs' ? [-0.79, -0.423, 0.208] : [-0.9, -0.4, 0.1], edge: [0.1, -0.2, 1], off: [0.46, -0.14, 0.177], footL: [0.15, 0.30, 0.22, 8, 20], footR: [-0.16, 0.04, 0.10, -18, 30] }],
    [0.60, { hipsR: [0, 2, 0], torso: [2, 2, 0], head: [2, 4, 4], tumble: -89, offRoot: 0, elbowR: 0, mainRoot: 1, main: [-0.531, 1.09, -0.152], tip: [-0.84, -0.52, 0.104], off: [0.411, -0.213, 0.11], footL: [0.15, 0.10, 0.06, 14, 35], footR: [-0.17, -0.195, 0.015, -24, 12] }],
    [0.73, { hipsR: [9, 4, 1], tumble: -88, tumbleRoll: 4, footL: [0.18, -0.126, 0.072, 13, 23], footR: [-0.182, -0.146, 0.018, -21, 14] }],
    [0.92, { hips: [-0.055, -0.115, 0], hipsR: [19, 9, -6], torso: [10, 13, 9], head: [3, 31, 0], tumble: -82, offRoot: 1, elbowR: s === 'gs' ? -46 : 0, tumbleRoll: 11, main: [-0.479, 1.077, -0.111], tip: [-0.89, -0.39, 0.16], off: s === 'sns' ? [0.397, 1.09, 0.117] : [0.349, 1.074, s === 'gs' ? -0.223 : -0.138], footL: [0.148, -0.032, 0.241, 10, 9], footR: [-0.16, -0.065, 0.02, -20, 12] }],
    // Keep the sword fist low while the shoulder rises above it.
    [1.00, { off: s === 'sns' ? [0.416, 0.973, 0.113] : [0.342, 0.976, s === 'gs' ? -0.292 : -0.19], main: [-0.463, 0.978, -0.162] }],
    [1.07, { hips: [-0.079, -0.28, -0.073], hipsR: [13, 14, -7], torso: [-3, 31, 15], head: [-10, 49, 2], tumble: -69, off: s === 'sns' ? [0.398, 0.796, 0.061] : [0.333, 0.78, s === 'gs' ? -0.334 : -0.211], elbowR: s === 'gs' ? -46 : 0, tumbleRoll: 17, attach: 0, main: [-0.416, 0.827, -0.225], tip: [-0.92, -0.24, 0.322], footR: [-0.165, -0.09, 0, -27, 15] }],
    [1.18, { hips: [-0.044, -0.46, -0.10], hipsR: [-4, 14, -2], torso: [-16, 48, 12], head: [-4, 49, 0], tumble: -44, elbowR: 0, ground: 1, tumbleRoll: 9, mainRoot: 1, main: [-0.47, 0.423, -0.315], tip: [-0.84, -0.16, 0.53], edge: [0, -1, 0], off: s === 'sns' ? [0.355, 0.605, -0.035] : [0.315, 0.51, -0.263], offRoot: 1, attach: 0, footL: [0.142, -0.01, 0.014, 6, 0], footR: [-0.15, -0.079, 0, -30, 9] }],
    [1.42, { hips: [0, -0.52, -0.02], hipsR: [-14, 26, 0], torso: [-14, 56, 2], head: [-2, 24, 0], tumble: -4, ground: 1, tumbleRoll: 0, mainRoot: 0, main: [-0.452, -0.308, 0.196], tip: [-0.2, 0.1, 1], offRoot: 0, off: [0.328, -0.213, 0.322], attach: 0, footL: [0.12, 0.26, 0, 6, 0], footR: [-0.14, -0.14, 0, -34, 46], look: 0.5 }],
    [1.62, { attach: 0, hips: [0, -0.38, 0.04], hipsR: [-18, 26, 0], torso: [-14, 48, 0], head: [-2, 16, 0], tumble: 0, ground: 0 }],
    [1.86, { hips: [0, -0.15, 0.01], hipsR: [-22, 9, 0], torso: [-15, 18, 0], head: [-2, 8, 0], look: 1, breath: 1, ...rest(s) }],
  ], feet: { R: [[1.74, 1.96, -0.13, -3.78, -44, 0.04]], L: [[1.52, 1.74, 0.10, -3.40, 6, 0.05]] } }),
  drink: drink(false), drinkEmpty: drink(true),
  // the knees go first. He sways there, then the body follows
  death: s => ({ stance: 'current', fade: 0.06, lead: { hips: 0, torso: 0, head: -0.05 }, keys: [
    [0.14, { hips: [0, -0.06, -0.08], hipsR: [-10, -6, 0], torso: [14, -16, -6], head: [6, 6, 8], look: 0, breath: 0, main: [-0.392, -0.198, 0.226], tip: [-0.2, 0.1, 1], edge: [0, -1, 0], off: [0.34, -0.28, 0.14], attach: 0, footL: [0.12, 0.16, 0, 6, 0], footR: [-0.13, -0.20, 0, -36, 10] }],
    [0.34, { hips: [0.01, -0.30, -0.04], hipsR: [-8, 14, 0], torso: [4, 18, -3], head: [4, 26, 2], main: [-0.474, -0.318, 0.228], tip: [-0.2, -0.135, 0.9], footL: [0.13, 0.02, 0, 6, 30], footR: [-0.14, -0.22, 0, -24, 48] }],
    [0.52, { hips: [0, -0.535, 0.0], hipsR: [-4, 6, 0], torso: [2, 30, 0], head: [0, 44, 0], curlR: 0.8, ...kneelFeet }],
    [0.66, { hips: [0, -0.515, 0.0], torso: [0, 20, 1], head: [0, 34, 4], main: [-0.492, -0.339, 0.245], tip: [-0.27, -0.15, 0.8], mainFree: 0, off: [0.414, -0.332, 0.21], offFree: 0, ...(s === 'tb' ? { offTip: [0.4, 0.1, 1] } : {}) }],
    [0.96, { hips: [-0.01, -0.525, -0.02], hipsR: [-3, 2, -2], torso: [-3, 12, 4], head: [-2, 28, 9], main: [-0.448, -0.443, 0.24], tip: [-0.43, -0.13, 0.79], curlR: 0.5, curlL: 0.3 }],
    [1.16, { hips: [0, -0.53, 0.02], hipsR: [0, 10, -2], torso: [4, 26, 2], head: [0, 40, 6], tumble: 4, ground: 0.5, main: [-0.496, -0.353, 0.185], tip: [-0.48, -0.01, 0.7] }],
    [1.42, { hips: [0, -0.10, 0.0], hipsR: [4, 6, 0], torso: [10, 8, 3], head: [30, -8, 8], tumble: 78, tumbleRoll: 3, ground: 1, main: [-0.486, 0.14, 0.11], tip: [-0.75, 0.54, -0.02], edge: [0.2, 1, 0], off: [0.433, -0.388, 0.039], ...(s === 'tb' ? { offFree: 0, offTip: [0.9, 0.5, -0.06], offEdge: [0.4, -1, 0] } : {}), footL: [0.15, -0.12, 0.0, 10, 82], footR: [-0.15, -0.16, 0.02, -14, 82] }],
    [1.54, { hips: [0, 0.03, 0], hipsR: [5, -3, 0], torso: [11, -5, 3], head: [52, -16, 6], tumble: 89, tumbleRoll: 4, main: [-0.51, 0.25, 0.06], footL: [0.17, -0.14, 0, 12, 82], footR: [-0.16, -0.20, 0.03, -16, 80] }],
    [1.72, { hips: [0, 0.06, 0], hipsR: [5, 1, 0], torso: [11, 0, 3], head: [58, -6, 6], tumble: 88, footL: [0.18, -0.03, 0, 16, 80], footR: [-0.16, -0.02, 0, -20, 78], curlR: 0.35 }],
    [3.40, { torso: [11, 0.6, 3], head: [59, -5, 7], curlR: 0.3, curlL: 0.25 }],
  ] }),
};
