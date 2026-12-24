import type { ClipBook } from '../../clip.ts';
import { ROLLS } from './rolls.ts';
export const EVADE: ClipBook = {
  // solved against the ground by tools/motion-player/roll.mjs; he always rolls the way he faces
  roll: s => ROLLS[s] ?? ROLLS.sns,
  // the same with a long blade that still hangs on his left: he hugs it there with both hands and brings it round in front as he stands
  'roll<': () => ROLLS['gs<'] ?? ROLLS.gs,
  backstep: s => ({ stance: 'current', to: true, fade: 0.06, lead: { hips: 0.02 }, keys: [
    [0.07, { ...(s === 'gs' ? { elbowR: 58 } : {}), hips: [0, -0.16, -0.10], hipsR: [-22, 14, 0], torso: [-18, 26, 0], head: [-2, 10, 0], breath: 0 }],
    [0.17, { hips: [0, -0.06, -0.05], hipsR: [-20, -2, 0], torso: [-14, 15, 0], head: [-2, 8, 0], shrugL: 6, shrugR: 6 }],
    [0.33, { hips: [0, -0.20, -0.02], hipsR: [-26, 10, 0], torso: [-20, 27, 0], head: [-2, 10, 0], shrugL: 0, shrugR: 0 }],
    [0.42, { hips: [0, -0.18, -0.01], hipsR: [-26, 9, 0], torso: [-19, 24, 0] }],
  ], feet: { L: [[0.08, 0.36, 0.11, -2.0, 6, 0.13]], R: [[0.04, 0.29, -0.14, -2.42, -44, 0.12]], heelL: [[0, 0], [0.07, 30], [0.2, 25], [0.36, 0]], heelR: [[0.0, 0], [0.24, 30], [0.40, 0]] } }),
};
