// Scripted moments: waking, resting, taking a weapon, the fire, the gate, the killing blow, the banner.
import type { ClipBook, ClipDef } from '../../clip.ts';
import type { Key } from '../../pose.ts';
import { WAKE } from './wake.ts';
const bannerHold: Key = { hips: [-0.02, -0.03, 0], hipsR: [6, 0, -2], torso: [2, 1, 2], head: [6, 9, 0], look: 0, main: [-0.235, -0.13, 0.20], tip: [0.02, 1, 0.03], edge: [0, 0, 1], mainFree: 0, curlR: 0.95, off: [0.25, -0.57, 0.05], offFree: 0.7, attach: 0, footL: [0.12, 0.03, 0, 12, 0], footR: [-0.12, -0.04, 0, -14, 0], breath: 0.8 };
// Shared by the end of the catch, the vigil and the start of the lift.
export const plantedBanner: Key = {
  ...bannerHold, main: [-.235, 1.349, .251], mainRoot: 1, slide: .188, curlR: .49,
};
export const STORY: ClipBook = {
  // two beats: the blade goes in and stops; he leans on it; then it is wrenched out sideways
  critical: s => {
    const two = s === 'gs' ? { attach: 1 } : {}, away: Key = s === 'gs' ? {} : { off: [0.34, -0.22, 0.278], offTip: s === 'sns' ? [0.2, 1, 0.2] : [0.1, 0.4, 0.9], offEdge: s === 'sns' ? [0.9, 0, 0.5] : [0, -0.9, 0.4] };
    const brace: Key = s === 'gs' ? {} : { off: [0.10, 0.04, 0.46], offTip: s === 'sns' ? [0.1, 1, 0.1] : [-0.6, 0.6, 0.4], offEdge: s === 'sns' ? [0.5, 0, 1] : [0.2, 0.4, 0.9] };
    return { stance: 'current', to: true, fade: 0.10, lead: { hips: 0.05, torso: 0.02 }, keys: [
      [0.24, { hips: [-0.03, -0.18, -0.12], hipsR: [-50, 6, 3], torso: [-66, 10, 7], head: [-8, 2, 0], ...two, main: [-0.295, -0.071, -0.087], tip: [0.18, 0.18, 1], edge: [0.2, -1, 0], ...away }],
      [0.48, { hips: [-0.04, -0.22, -0.14], hipsR: [-54, 8, 3], torso: [-72, 12, 7], main: [-0.27, -0.18, -0.25], tip: [0.14, 0.22, 1] }],
      [0.62, { hips: [0.02, -0.18, 0.16], hipsR: [4, 10, -1], torso: [6, 14, -1], head: [0, -6, 0], main: [-0.07, 0.02, 0.46], tip: [0.02, 0.24, 1], edge: [0.2, -1, 0.2], ...brace, shrugR: 5 }],
      [0.70, { hips: [0.03, -0.15, 0.22], hipsR: [12, 9, -2], torso: [16, 14, -2], main: [-0.03, 0.04, 0.48] }],
      [1.02, { hips: [0.03, -0.10, 0.25], hipsR: [13, 7, -2], torso: [12, 12, 0], head: [2, -14, 0], main: [-0.03, 0.08, 0.44], tip: [0.02, 0.32, 1] }],
      [1.36, { hips: [0.02, -0.17, 0.22], hipsR: [16, 12, -2], torso: [22, 20, -3], head: [4, -6, 0], main: [0.0, 0.03, 0.42], tip: [-0.04, 0.30, 1] }],
      [1.55, { hips: [-0.02, -0.17, 0.02], hipsR: [-24, 4, 2], torso: [-34, 2, 6], head: [-2, 0, 0], main: [-0.32, -0.02, 0.22], tip: [-0.40, 0.30, 0.88], edge: [-0.9, 0, -0.4], ...away }],
      [1.70, { hips: [-0.04, -0.18, -0.08], hipsR: [-44, 5, 3], torso: [-66, 5, 9], main: [-0.46, -0.04, -0.04], tip: [-0.95, 0.22, 0.1], edge: [0, -0.4, -1] }],
      [1.95, { hips: [-0.04, -0.17, -0.09], hipsR: [-46, 6, 3], torso: [-68, 8, 8], head: [-6, 4, 0], main: [-0.44, -0.16, -0.08], tip: [-0.93, -0.04, -0.06], edge: [0, -1, -0.2], shrugR: 0 }],
      [2.40, { hips: [0, -0.10, -0.02], hipsR: [-30, 4, 0], torso: [-28, 9, 1], head: [-2, 5, 0], main: [-0.34, -0.241, 0.325], tip: [-0.39, 0.146, 1], edge: [0, -1, 0.2] }],
    ], feet: { L: [[0.42, 0.62, 0.13, 0.98, 6, 0.07], [1.98, 2.25, 0.10, -0.30, 6, 0.05]], R: [[0.06, 0.26, -0.15, -0.26, -52, 0.04], [1.44, 1.66, -0.17, -0.42, -56, 0.05], [2.2, 2.44, -0.13, -0.68, -44, 0.04]], heelR: [[0.44, 0], [0.62, 46], [1.4, 40], [1.52, 0]], heelL: [[1.8, 0], [1.96, 14], [2.1, 0]] } };
  },
  // face down in the shallows; computed, see tools/wake
  wake: WAKE,
  // the weapon stands in the mud before him: reach, grip, a hard pull, a look along the blade
  takeWeapon: s => ({ stance: 'current', to: true, hold: [...({ sns: ['sword', 'shield'], gs: ['greatsword'], tb: ['bladeR', 'bladeL'] }[s] ?? [])].flatMap((w, i) => [[0, w, 'hidden'], [0.68, w, i ? 'L' : 'R']]).sort((a, b) => +a[0] - +b[0]) as ClipDef['hold'], lead: { hips: 0.04, torso: 0.02, head: 0.08 }, from: false, keys: [
    [0, { hips: [0.012, -0.02, 0], hipsR: [-5, 1, 2], torso: [3, 3, -2], head: [2, 14, 0], attach: 0, main: [-0.25, -0.57, 0.05], mainFree: 1, off: [0.25, -0.57, 0.07], offFree: 1, curlR: 0.3, curlL: 0.35, look: 0 }],
    [0.42, { hips: [0, -0.14, 0.06], hipsR: [10, 14, 0], torso: [18, 28, -2], head: [2, 32, 0], main: [-0.08, -0.26, 0.46], tip: [0, -1, 0.05], edge: [0, 0.05, 1], mainFree: 0, curlR: 0.15, ...(s === 'gs' ? {} : { off: [0.10, -0.28, 0.40], offFree: 0, offTip: [0, 1, 0.2], offEdge: [0.3, 0, 1], curlL: 0.15 }) }],
    [0.66, { ...(s === 'gs' ? {} : { off: [0.10, -0.30, 0.40], curlL: 0.95 }), hips: [0, -0.20, 0.06], hipsR: [12, 17, 0], torso: [20, 34, -2], main: [-0.07, -0.30, 0.46], curlR: 0.98 }],
    [0.757, { hips: [-0.028, -0.235, 0.035], torso: [14, 36, 5], head: [3, 33, 4], shrugR: -4, main: [-0.082, -0.296, 0.458], attach: s === 'gs' ? 1 : 0, offFree: 0, curlL: 0.98 }],
    [0.91, { ...(s === 'gs' ? { elbowR: -25 } : {}), hips: [-0.053, -0.079, -0.043], torso: [-8, 6, 8], head: [-4, 24, 1], main: [-0.145, -0.14, 0.42], tip: [-0.04, -0.96, 0.28], shrugR: 6 }],
    [1.02, { ...(s === 'gs' ? { elbowR: -25 } : {}), hips: [-0.01, -0.05, -0.02], hipsR: [-14, 0, 1], torso: [-16, -2, 2], head: [0, 8, 0], main: [-0.18, 0.10, 0.36], tip: [-0.115, -0.74, 0.69], edge: [0, 0.4, 0.9] }],
    [1.305, { ...(s === 'gs' ? { elbowR: -35 } : {}), hips: [-0.034, -0.088, -0.03], hipsR: [-16, 2, 0], torso: [-14, 4, 2], head: [6, 2, 0], main: [-0.17, -0.12, 0.36], tip: [0.5, 0.75, 0.55], edge: [-0.2, -0.5, 0.8], off: [0.20, -0.34, 0.26], offFree: 0, curlL: 0.95 }],
    [1.536, { ...(s === 'gs' ? { elbowR: 22 } : {}), head: [10, 0, 2], main: [-0.17, -0.10, 0.37], tip: [0.42, 0.85, 0.5], look: 0.4 }],
    // One test of the balance before committing to a guard.
    [1.755, { ...(s === 'gs' ? { elbowR: 22 } : {}), hips: [0.014, -0.077, 0.023], torso: [-20, 13, 5], head: [0, 9, -3], main: [-0.28, -0.30, 0.391], tip: [-0.46, 0.15, 0.88], edge: [0, -1, 0.15], shrugR: -5, look: 0.75 }] ] }),
  // one knee down, hand held out over the ash until it catches
  kindle: s => ({ stance: 'current', to: true, lead: { hips: 0, torso: 0.03, head: 0.05 }, keys: [
    [0.40, { hips: [0, -0.30, 0.02], hipsR: [-8, 16, 0], torso: [-4, 38, 0], head: [0, 34, 0], look: 0, attach: 0, main: [-0.458, -0.352, 0.211], tip: [-0.1, s === 'gs' ? -0.05 : -0.2, 1], edge: [0, -1, 0], off: [0.18, -0.34, 0.32], offFree: 0, offTip: [-0.9, 0.2, 0.1], offEdge: s === 'sns' ? [0.1, 0.9, 0.4] : [0, -0.4, 1], footL: [0.12, 0.28, 0, 6, 0], footR: [-0.14, -0.26, 0, -14, 55], curlL: 0.3 }],
    [0.75, { hips: [0, -0.515, 0], hipsR: [-10, 8, 0], torso: [-8, 26, 0], head: [2, 34, 0], off: [0.08, -0.20, 0.50], curlL: 0.08, footL: [0.12, 0.34, 0, 6, 0], footR: [-0.14, -0.38, 0, -10, 80] }],
    [1.10, { torso: [-10, 30, 0], off: [0.07, -0.24, 0.52], curlL: 0.05 }],
    [1.24, { torso: [-5, 20, -2], head: [4, 22, 2], off: [0.10, -0.16, 0.46], curlL: 0.25 }], // it catches: a small start
    [1.70, { torso: [-6, 23, 0], head: [2, 27, 0], off: [0.13, -0.24, 0.42] }],
    [2.05, { hips: [0.01, -0.40, 0.08], hipsR: [-12, 22, 0], torso: [-6, 40, 0], head: [0, 20, 0], off: [0.18, -0.36, 0.28], footL: [0.12, 0.32, 0, 6, 0], footR: [-0.14, -0.30, 0, -20, 60] }],
    [2.36, { hips: [0, -0.13, 0.03], hipsR: [-18, 10, 0], torso: [-12, 20, 0], head: [0, 8, 0], look: 0.7, footL: [0.11, 0.24, 0.03, 6, 10], footR: [-0.13, -0.20, 0.02, -38, 25] }] ] }),
  // hand first, then the shoulder, head down, pushing through something that does not want him
  fogWalk: s => ({ stance: 'current', to: true, lead: { hips: 0, torso: 0, head: 0 }, keys: [
    [0.45, { hips: [0, -0.07, 0.02], hipsR: [-10, 6, 0], torso: [-16, 10, 0], head: [-4, 10, 0], look: 0.2, attach: 0, elbowR: s === 'gs' ? 46 : 0, main: s === 'gs' ? [-0.487, -0.284, 0.247] : [-0.30, -0.42, 0.02], tip: [-0.1, s === 'gs' ? -0.06 : -0.2, 1], edge: [0, -1, 0], off: [0.09, 0.02, 0.47], offFree: 0, offTip: s === 'sns' ? [0.1, 1, 0.1] : [-0.4, 1, 0], offEdge: s === 'sns' ? [0.2, 0, 1] : [0.1, 0.8, 0.6], curlL: 0.12 }],
    [1.00, { hips: [0, -0.10, 0.05], hipsR: [-14, 12, 1], torso: [18, 24, -3], head: [0, 26, 0], off: [0.08, 0.06, 0.46] }],
    [1.55, { hips: [0, -0.09, 0.05], hipsR: [2, 11, -1], torso: [8, 21, 0], head: [2, 22, 0], off: [0.18, 0.04, 0.44] }],
    [2.10, { hips: [0, -0.06, 0.02], hipsR: [-12, 5, 0], torso: [-8, 9, 0], head: [0, 4, 0], look: 1, off: [0.24, -0.20, 0.30], offTip: s === 'sns' ? [0.1, 1, 0.1] : [-0.3, 0.6, 0.7], offEdge: s === 'sns' ? [0.7, 0, 0.7] : [0, -0.8, 0.5] }] ],
    feet: { R: [[0.05, 0.50, -0.10, 0.62, -14, 0.07], [0.98, 1.44, -0.10, 1.90, -12, 0.07], [1.92, 2.36, -0.13, 3.22, -40, 0.06]], L: [[0.52, 0.97, 0.10, 1.25, 8, 0.07], [1.46, 1.90, 0.10, 2.58, 8, 0.07], [2.30, 2.56, 0.10, 3.60, 6, 0.04]],
      heelL: [[0.3, 0], [0.5, 32], [0.7, 0], [1.24, 0], [1.44, 32], [1.6, 0]], heelR: [[0, 0], [0.05, 20], [0.3, 0], [0.76, 0], [0.96, 32], [1.2, 0], [1.7, 0], [1.9, 32], [2.1, 0]] } }),
  // the standard stands by itself at arm's length. He does not want to. He takes it; it is far too heavy; he lifts it
  takeBanner: { stance: 'none', from: true, lead: { hips: 0.05, torso: 0.02, head: 0.15 }, hold: [[0, 'standard', { at: [0, 1.35, 0.46], tip: [0, 1, 0], edge: [0, 0, 1] }], [2.3, 'standard', 'R']], keys: [
    [0.70, { head: [0, -16, 0], look: 0, torso: [2, -2, -1] }],
    [1.30, { head: [0, 14, 0], torso: [6, 6, 0], main: [-0.18, -0.30, 0.26], mainFree: 0.6, tip: [0, 1, 0.1], edge: [0, 0, 1], curlR: 0.15 }],
    [1.55, { main: [-0.19, -0.32, 0.23], head: [0, 18, 0] }], // hesitates
    [2.20, { hips: [0, -0.04, 0.04], hipsR: [6, 3, 0], torso: [12, 9, 0], head: [2, 8, 0], main: [0, 1.35, 0.46], mainRoot: 1, mainFree: 0, tip: [0, 1, 0], edge: [0, 0, 1], curlR: 0.9 }],
    [2.90, { head: [0, 24, 0], torso: [8, 14, 0], main: [0, 1.35, 0.46] }],
    [3.35, { hips: [0, -0.10, 0.05], hipsR: [2, 8, 0], torso: [2, 16, 0], attach: 1, curlL: 0.95, offFree: 0 }],
    [3.95, { hips: [0, -0.19, 0.05], hipsR: [2, 10, 0], torso: [2, 20, 0], head: [0, 14, 0], main: [0, 1.33, 0.44], tip: [0, 1, 0.01], shrugR: 0, shrugL: 0 }], // sinks under it
    [4.65, { hips: [0, -0.02, -0.02], hipsR: [2, -4, 0], torso: [2, -9, 0], head: [0, -10, 0], main: [-0.06, 1.62, 0.36], tip: [0.02, 1, -0.06], shrugR: 8, shrugL: 8 }],
    [5.20, { hips: [0.01, -0.05, -0.01], hipsR: [4, 0, -1], torso: [3, -2, 1], main: [-0.14, 1.56, 0.30], tip: [0.04, 1, -0.02] }],
    [5.75, { attach: 0.0, offFree: 0.6, off: [0.20, -0.36, 0.16], main: [-0.23, 1.40, 0.22], tip: [0.02, 1, 0.03], shrugR: 0, shrugL: 0 }],
    [6.60, { ...bannerHold, main: [-0.235, 1.345, 0.20], mainRoot: 1 }], [7.0, { ...bannerHold, main: [-0.235, 1.345, 0.20] }] ],
    feet: { L: [[2.95, 3.35, 0.17, 0.10, 16, 0.04], [5.5, 5.85, 0.12, 0.03, 12, 0.03]], R: [[5.95, 6.3, -0.12, -0.04, -14, 0.03]] } },
  holdBanner: { stance: 'none', from: false, hold: [[0, 'standard', 'R']], keys: [
    [0, plantedBanner],
    [2.2, { hips: [-.026, -.032, 0], torso: [2.5, 2.2, 2.2], head: [7, 11, .5], main: [-.2242, 1.3486, .2577], tip: [.028, 1, .035] }],
    [4.2, { hips: [-.016, -.028, 0], torso: [1.2, .5, 1.6], head: [3, 6, 0], main: [-.2458, 1.3494, .2456], tip: [.012, 1, .026] }],
  ] },
};
