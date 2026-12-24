import type { ClipDef } from '../../clip.ts';
import { smooth } from '../../math.ts';
import { breathing, curve, read } from './performance.ts';
import { fold } from './samples.ts';
import { C, fixArc, type Key, type Pose } from '../../pose.ts';
import type { V3 } from '../../skeleton.ts';

// At the post. Keep spike and yard fixed even when the glove slips on the wood.
export const POLE: [number, number] = [-.40, .08], SUNK = .618;
export const slid = (s: number, p: [number, number] = POLE): Key => ({ mainRoot: 1, main: [p[0], SUNK + s, p[1]], slide: s });
export const VF = { L: [.135, .03, 12] as V3, R: [-.145, -.02, -20] as V3 };
export const VIGIL: Key = {
  hips: [-.073,-.062,-.027], hipsR: [-5,5,3], torso: [-16,17,10], head: [-9,32,6],
  ...slid(.17), tip: [0,1,0], edge: [0,0,1], elbowR: -12, shrugR: 7, curlR: .89,
  off: [.447,-.683,.05], offTip: [-.2,-.1,1], offEdge: [.05,-1,.1], offFree: .76,
  elbowL: -8, shrugL: -11, curlL: .34, attach: 0, offSlide: 0, look: 0, breath: 0,
};
const post = { stance: 'p1', from: false, start: VF, lead: { hips: 0, torso: 0, head: 0 } };
const inhale: ClipDef['keys'] = [
  [0, VIGIL],
  [1.14, { hips: [-.074,-.061,-.028], torso: [-15.6,16.6,9.8], head: [-9,31.7,6], shrugL: -10.5 }],
  [2.72, { hips: [-.071,-.058,-.026], torso: [-15,15.4,9.4], shrugL: -9.2, shrugR: 8, off: [.451,-.678,.043] }],
  [3.12, { head: [-7.7,30.7,5.2], curlL: .38 }],
  [4.95, { hips: [-.076,-.063,-.027], torso: [-16,17.4,10.3], head: [-8.6,32.4,5.8], shrugL: -11, shrugR: 7, off: [.447,-.683,.05], curlL: .34 }],
];
// The weight is in the planted staff. The ribs sink between breaths,
// the free wrist and the edge of the helm follow. Settle into the same
// keyed stillness on both sides of the join with the turn.
function standing(t: number, p: Pose) {
  fixArc(p,C.off);
  const w = smooth(0,.74,t)*(1-smooth(6.48,8,t));
  breathing(p,t,w*.49);
  curve(p,fold,.16+.075*w,.54*w);
  p[C.curlR] -= .064*w*smooth(.37,2.13,t)*(1-smooth(2.96,4.92,t));
}

function listen(t: number, p: Pose) {
  if (t<=5.4) { standing(t,p); return; }
  fixArc(p,C.off);
  const life = 1-smooth(5.4,7.02,t);
  breathing(p,t,.49*life+.325*smooth(8.62,10.31,t)*(1-smooth(14.85,16.54,t))+
    .28*smooth(16.82,18.4,t)*(1-smooth(21.58,23.67,t)));
  const rise = smooth(5.45,8.72,t), h = 1-rise;
  curve(p,fold,.235*h,.54*life);
  // His hips come forward under the ribs. Leave the chin down until
  // he has stopped leaning on the standard.
  const press = smooth(5.52,6.61,t)*(1-smooth(7.25,8.77,t));
  const u=.74*h;
  p[C.hips+2] += .30*press*read(fold,u,2);
  p[C.hipsR+1] += .41*press*read(fold,u,4);
  p[C.torso+1] += .25*press*(read(fold,u,7)-.5);
  p[C.head+1] += .126*press;
  p[C.elbowR] += .145*press;
  p[C.shrugR] += .118*press;
  p[C.protL] += .14*press;
  p[C.off+2] += .31*press*read(fold,u,14);
  p[C.curlL] += .123*press;
}

export const vigil: ClipDef = { ...post, follow: standing, keys: [
  ...inhale,
  [5.72, { ...slid(.17), curlR: .89, shrugR: 7 }],
  [6.13, { hips: [-.071,-.061,-.029], torso: [-16.3,17.7,9.7], ...slid(.167), curlR: .67 }],
  [6.56, { ...slid(.184), shrugR: 9, curlR: .76 }],
  [6.79, { ...slid(.183), curlR: .95 }],
  [7.26, { hips: [-.076,-.064,-.028], ...slid(.171), shrugR: 7.3, torso: [-16,17.4,10.3], head: [-9.5,32.7,6] }],
  [8, VIGIL],
] };

export const hear: ClipDef = {
  ...post, follow: listen,
  thumbLift: t => 32 * smooth(12,12.29,t) * (1-smooth(12.29,12.8,t)),
  keys: [
    ...inhale,
    [5.4, { head: [-8,28.4,5.8] }],
    [5.61, { hips: [-.076,-.063,-.027], hipsR: [-5,5,3], torso: [-16,17.4,10.3], head: [-8,28.4,5.8], ...slid(.17), shrugR: 7, shrugL: -11, curlR: .89, elbowR: -12 }],
    // The pelvis comes off the loaded leg first. The helm hangs until the ribs are high.
    [6.24, { hips: [-.055,-.047,-.035], hipsR: [-3,4,2], torso: [-13,16.8,10], head: [-8,29,6], off: [.451,-.682,.047] }],
    [6.89, { hips: [-.019,-.017,-.023], hipsR: [-1,1.5,0], torso: [-6,12,7.4], head: [-8,29.5,6], ...slid(.166), shrugR: 4, shrugL: -9 }],
    [7.6, { hips: [.003,.003,-.009], hipsR: [0,0,0], torso: [-2,4,2.2], head: [-5,23,3], off: [.376,-.674,.099], elbowR: -6, shrugR: -1, shrugL: -3, curlR: .77 }],
    [8.32, { torso: [0,-2,0], hips: [.005,.007,-.005], head: [-2,9,1], ...slid(.198), off: [.372,-.672,.039], shrugR: 1, shrugL: 1 }],
    [8.86, { torso: [0,-2.5,0], head: [0,-1,0], off: [.364,-.686,.01], ...slid(.194) }],
    [9.25, { hips: [.003,.005,-.005], torso: [0,-1.8,0], head: [0,.5,0], shrugR: 0, shrugL: 0, off: [.360,-.686,.029], curlR: .69, ...slid(.192) }],
    // Close until the leather bites. The thumb alone runs back down.
    [10.2, { curlR: .69, elbowR: -6, ...slid(.192) }],
    [10.58, { curlR: 1, ...slid(.197), elbowR: -9 }],
    [11.02, { ...slid(.194), elbowR: -8, curlR: .96 }],
    [13.98, { hips: [.003,.005,-.005], torso: [0,-1.6,0], head: [0,.5,0], shrugR: 0, shrugL: 0, off: [.360,-.686,.029], ...slid(.194), curlR: .94 }],
    [14.3, { curlR: .9, ...slid(.193) }],
    [14.93, { hips: [-.006,-.003,-.007], torso: [-1,1,1], shrugR: -6, shrugL: -6, head: [-1,3,1], ...slid(.16), curlR: .48, off: [.363,-.692,.032] }],
    [15.5, { hips: [-.006,-.003,-.007], hipsR: [0,0,0], torso: [-1,1,1], head: [-1,3,1], off: [.363,-.692,.032], ...slid(.161), curlR: .54, elbowR: -7 }],
    // His left shoulder draws back. Lead with the eyes, stop with the chest.
    [16.09, { hips: [.006,-.008,-.003], hipsR: [1,0,0], torso: [2,1,.5], head: [18,2.6,0] }],
    [17.08, { hips: [.027,-.017,.003], hipsR: [8,1,-1], torso: [22,3,-1], head: [81,2,-3], off: [.329,-.675,-.121], ...slid(.382), elbowR: -11 }],
    [18.18, { hips: [.034,-.019,.005], hipsR: [12,1,-2], torso: [37,2,-3], head: [99,3,-5], off: [.272,-.668,-.187], ...slid(.435), curlR: .69, shrugL: -3 }],
    [18.7, { hips: [.03,-.017,.005], torso: [36,1.4,-2], head: [101,3.7,-4], ...slid(.431), off: [.278,-.673,-.162], shrugR: -3 }],
    [19.14, { hipsR: [12,1,-2], torso: [36,1,-2.2], head: [101,3.7,-4], shrugL: -2 }],
    [20.49, { hips: [.026,-.023,.002], hipsR: [11,1,-2], torso: [35,4,-2], head: [98,7,-4], off: [.276,-.681,-.173], ...slid(.425), shrugL: -8, shrugR: -6, curlR: .68 }],
    [20.76, { torso: [35,4,-2], head: [94,8,-4] }],
    [21.58, { hips: [.006,-.025,-.009], hipsR: [6,2,0], torso: [25,5,1], head: [61,10,0], off: [.330,-.676,-.117], ...slid(.376), elbowR: -9 }],
    [22.42, { hips: [-.039,-.037,-.023], hipsR: [-1,4,2], torso: [-4,8,4], head: [-3,19,3], off: [.371,-.68,.011], curlR: .86, shrugR: 1, ...slid(.22) }],
    [23.54, { hips: [-.076,-.065,-.027], hipsR: [-5,5,3], torso: [-16,17.6,10.3], head: [-9,32.4,6], ...slid(.168), off: [.447,-.683,.063], shrugR: 8 }],
    [24,VIGIL],
  ],
};
