// He has won. Nobody told him what comes after. The arms come down, the breath comes back; much later he looks round, and sees them kneel.
import type { ClipBook } from '../../clip.ts';
import type { Key } from '../../pose.ts';
import { STANCES, type StanceName } from '../../stances.ts';
export const WITNESS: ClipBook = {
  witness: s => {
    const I = STANCES[s as StanceName]?.idle ?? STANCES.none.idle, gs = s === 'gs', arm = s !== 'none';
    const low: Key = !arm ? {} : gs ? { attach: 0, main: [-0.385, -0.485, 0.21], tip: [-0.189, -0.531, 0.83], edge: [0, -0.78, -0.62], mainFree: 0, off: [0.287, -0.53, 0.12], offTip: [0, -0.2, 1], offEdge: [0, -1, 0], offFree: 0.6, curlL: 0.35 }
      : { main: [-0.27, -0.55, 0.04], tip: [-0.16, -0.80, 0.58], edge: [0, -0.58, -0.8], mainFree: 0, off: [0.293, -0.55, 0.067], ...(s === 'sns' ? { offTip: [0.12, 1, 0.02] as [number, number, number], offEdge: [1, 0, 0.12] as [number, number, number] } : { offTip: [0.16, -0.80, 0.58] as [number, number, number], offEdge: [0, -0.58, -0.8] as [number, number, number] }) };
    // the shield sinks first, then the point of the sword
    const slack: Key = !arm || gs ? low : { ...low, off: [0.303, -0.588, 0.073], tip: [-0.135, -0.87, 0.50] };
    const stand: Key = { hips: [0.015, -0.022, -0.01], hipsR: [-4, 2, 2], torso: [-3, 3, -2], head: [-6, 3, 0] };
    // the iron comes round him, not through him: the hilt wide of the belt on its way forward, the left blade off the thigh
    const io = I as { off?: number[] }, wide: Key = s === 'tb' && io.off ? { off: [io.off[0] + 0.07, io.off[1], io.off[2] + 0.02] } : {}, round: [number, Key][] = gs ? [[3.4, { main: [-0.41, -0.66, 0.06] }], [4.4, { main: [-0.47, -0.55, 0.18] }], [5.6, { main: [-0.47, -0.52, 0.23] }]] : [];
    return { stance: 'current', from: true, lead: { hips: 0.05, torso: 0.03, head: 0.05 }, keys: [
      [0.01, { ...(I as Key), ...wide, hips: [0.02, -0.09, 0], torso: [-10, 17, 2], head: [0, 4, 0], look: 0.9, breath: 2.6, shrugR: 5, shrugL: 5 }],
      [3.0, { torso: [-10, 14, 2], breath: 2.4, ...wide }], ...round, [6.9, { ...wide, ...(gs ? { main: [-0.45, -0.57, 0.22] as [number, number, number] } : {}), hips: [0.02, -0.07, 0], torso: [-9, 12, 2], breath: 2.0 }],
      // seen
      ...(gs ? [[7.8, { main: [-0.42, -0.56, 0.23] }] as [number, Key]] : []),
      [8.7, { ...stand, ...low, breath: 1.4, look: 1, shrugR: 0, shrugL: 0 }],
      [12.4, { ...stand, torso: [-3, 4, -2] }], [14.6, { ...stand, torso: [-2, 2, -2] }], [15.3, { hips: [0.012, -0.018, -0.03], torso: [-2, -1, -1], head: [-6, 3, 0], breath: 0.7 }],
      // his hat goes down after the other's knee, a little; it is all the answer he has
      [15.7, { ...stand, ...low }], [16.3, { ...slack, hips: [0.01, -0.03, -0.02], torso: [-3, 5, -4], shrugL: -7, shrugR: 0 }], [16.6, { head: [-6, 5, 0], shrugR: -5 }], [16.85, { torso: [-3, 9, -3], head: [-4, 25, 1] }], [18.2, { ...slack, torso: [-3, 9, -3], head: [-4, 26, 1] }],
      [19.0, { ...stand, look: 1, breath: 0.9, shrugL: 0, shrugR: 0 }],
      // a sound behind him, of a great many knees
      [19.75, { hipsR: [6, 2, 1], torso: [22, 3, 0], head: [58, 6, -3], look: 0 }], [24.4, { hipsR: [6, 2, 1], torso: [24, 3, 0], head: [66, 4, -3] }],
      [26.0, { ...stand, look: 1, head: [0, 10, 0] }], [40, { ...stand, ...low, breath: 0.8, look: 1 }],
    ] };
  },
};
