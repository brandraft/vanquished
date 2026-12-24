// The approach ends before the stab. All distances are measured from
// the launch point, including the brace and the steps out of the wound.
import type { Move } from '../../../core/moves.ts';
import type { Clip, Step } from '../../clip.ts';
import { smooth } from '../../math.ts';

export function criticalApproach(move: Move, d: number): Move {
  return { ...move, root: [
    [0, 0, 0], [0.07, 0.06 * d + 0.022, 0], [0.18, 0.36 * d + 0.12, 0],
    [0.33, 0.84 * d + 0.25, 0], [0.44, d + 0.32, 0],
    [0.60, d + 0.55, 0], [1.6, d + 0.55, 0], [2.7, d - 0.50, 0],
  ] };
}

export function criticalStride(clip: Clip, move: Move, d: number): Clip {
  // Never mutate the cached stance. Over a long approach the rear boot
  // passes the guard, the left catches the weight, the right digs in.
  const steps: [Step[], Step[]] = [[], []], [left, right] = steps;
  const run = smooth(0.16, 1.9, d);
  if (Math.abs(d) > 0.25) {
    right.push([0, 0.15, -0.13, 0.42 * d + 0.075, -20, 0.10 + 0.12 * run]);
    left.push([0.10, 0.30, 0.14, 0.86 * d + 0.175, 8, 0.07 + 0.11 * run]);
    right.push([0.235, 0.415, -0.15, d + 0.10, -38, 0.07 + 0.09 * run]);
  } else right.push([0.06, 0.26, -0.15, d + 0.10, -38, 0.085]);
  for (let f = 0; f < 2; f++) for (const step of clip.steps[f]) {
    if (f && step[0] < 0.42) continue;
    steps[f].push([step[0], step[1], step[2], step[3] + d, step[4], step[5]]);
  }
  return { ...clip, move, steps, firstStep: [[left[0][0], left[0][1]], [right[0][0], right[0][1]]] };
}
