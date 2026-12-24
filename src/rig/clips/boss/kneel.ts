// The end of the vigil. He sinks as he always has, a hand above the water. He tries to rise, because that is what he does.
// Then he sees who is standing there, puts the sword down like something borrowed, and kneels because he wants to.
// Root space: +Z looks at the one who won. The standard stands at his right hand from the first frame.
import { LAYOUT } from '../../../core/types.ts';
import { rise, lower, fold } from './samples.ts';
import { curve, read } from './performance.ts';
import { smooth } from '../../math.ts';
import type { ClipBook, ClipDef } from '../../clip.ts';
import { C, type Key } from '../../pose.ts';
import type { V3 } from '../../skeleton.ts';
/** where the pole stands, and the height of its grip mark (units of 1.88 m) */
export const KING_POLE: V3 = [-0.52, 0.618, 0.42];
const PALM: Key = { offRoot: 1, off: [0.18, 0.62, 0.30], offTip: [-1, 0.1, 0.15], offEdge: [0.1, -0.35, 1], offFree: 0, curlL: 0.42 };
const lean = (y: number, z = 0.455, x = -0.17, lx = -0.03): Key => ({ mainRoot: 1, main: [x, y, z], tip: [lx, -1, 0.22], edge: [0, 0.2, 1], attach: 0, mainFree: 0, curlR: 0.95 });
const FL: Key['footL'] = [0.16, 0.226, 0, 9, 0], FR: Key['footR'] = [-0.16, -0.44, 0, -12, 58];
const WEST = Math.atan2(LAYOUT.sunDir[0], LAYOUT.sunDir[2]);
const YARD: V3 = [Math.sin(WEST), 0, -Math.cos(WEST)];
/** the sword as he lets go of it, and its way down: it falls as it was held, the point finds the ground first, the hilt follows. Lands at t = GONE + 0.45 */
const GONE = 11.62, LET = (p => ({ main: [-0.29, 0.54, 0.46] as V3, tip: [0.985 * Math.cos(p), -Math.sin(p), -0.17 * Math.cos(p)] as V3, edge: [0, 0, 1] as V3 }))(0.13);
/** where its heart is in that moment, read off the rig: he holds it a palm below the mark */ const OUT: V3 = [-0.3553, 0.5487, 0.4713];
// The last turn of the wrist carries the blade past the advanced boot.
// Once its point touches, only the hilt continues to fall.
const FALL = Array.from({ length: 29 }, (_, i): [number, 'bossSword', { at: V3; tip: V3; edge: V3 }] => {
  const t = i / 60, y = Math.max(.02, OUT[1] - 4.9*t*t/1.88);
  const s = Math.min(.146, (y-.02)/1.2), c = Math.sqrt(1-s*s), a = -.104 + .66*Math.min(.41,t);
  return [GONE + t, 'bossSword', { at: [OUT[0],y,OUT[2]], tip: [Math.cos(a)*c,-s,Math.sin(a)*c], edge: [0,0,1] }];
});
const kneelKing: ClipDef = { stance: 'p2', to: false, from: false, fade: 0, lead: { hips: 0.10, torso: 0.04, head: -0.05 }, start: { L: [0.17, 0.27, 8], R: [-0.17, -0.40, -30] },
  solveWeight: t => 1 - smooth(12.8, 13.48, t),
  follow(t,p) {
    // Before he stands the first time his hand has to push the hilt
    // down under his shoulder. Halfway through the load he gives way.
    // Keep the two knee contacts and the sword drop on their own clocks.
    const weight = smooth(2.45,3.75,t)*(1-smooth(4.89,6.15,t));
    const heave = smooth(3.34,4.84,t)*(1-smooth(5,5.79,t));
    if (weight) {
      curve(p,rise,heave*.65,weight*.49);
      p[C.protR] += weight*.16;
      p[C.shrugR] += weight*(.12-.23*heave);
      p[C.torso+1] += weight*(read(rise,heave*.76,7)-.52)*.26;
      p[C.head+1] += weight*(.22-.19*heave);
      p[C.elbowL] += weight*.15;
      p[C.curlL] += weight*.17;
    }
    const stand = smooth(9.76,11.17,t)*(1-smooth(11.83,13.84,t));
    if (stand) curve(p,rise,smooth(9.43,13.51,t),stand*.53);
    const sink = smooth(13.69,14.47,t)*(1-smooth(15.07,16.42,t));
    if (sink) {
      const u = smooth(13.96,15.12,t);
      curve(p,lower,u,.42*sink);
      p[C.torso+1] += sink*(read(lower,u,7)-.48)*.21;
      p[C.head+1] += sink*(read(lower,u,10)-.42)*.29;
      p[C.elbowL] += .24*sink;
      p[C.off+2] += .27*sink*read(lower,u,14);
      p[C.shrugL] -= .12*sink;
    }
    // Balance on the grounded right knee before lifting the left foot.
    // As he folds, the empty hand reaches out over the water. Let it
    // fall after the second impact, a little later than the breastplate.
    const reach = smooth(14.04,14.98,t)*(1-smooth(15.32,15.96,t));
    const catchKnee = smooth(15.56,16.045,t)*(1-smooth(16.16,16.69,t));
    const trail = smooth(15.69,16.14,t)*(1-smooth(16.19,16.71,t));
    p[C.torso+1] += .35*reach + .273*catchKnee;
    p[C.head+1] += .24*reach + .26*trail;
    p[C.main] -= .098*reach;
    p[C.main+1] += .236*reach - .06*trail;
    p[C.main+2] += .22*reach + .12*trail;
    p[C.shrugR] -= .14*reach + .17*catchKnee;
    p[C.protR] += .16*reach;
    p[C.off+1] += .067*reach;
    p[C.off+2] += .11*reach + .10*trail;
    p[C.elbowL] += .43*reach;
    p[C.shrugL] -= .22*catchKnee;
    p[C.curlL] += .17*trail;
    const bow = smooth(16.28,17.68,t);
    if (bow) curve(p,fold,.43*bow,.62*bow);
    // Restore shoulder-relative arcs as the hands leave the sword and knee.
    const free = smooth(12.8,13.48,t);
    for (const j of [C.main,C.off]) {
      const d = Math.hypot(p[j],p[j+1],p[j+2]);
      if (d < .08) continue;
      const scale = 1 + free * (p[j+3]/d-1);
      p[j] *= scale; p[j+1] *= scale; p[j+2] *= scale;
    }
    // The open hand bears on the outside of the knee guard.
    const brace = smooth(.15,.92,t)*(1-smooth(12.5,13.03,t));
    p[C.off] += 0.059 * brace;
    p[C.off+1] += 0.116 * brace;
    // Lead with the elbow to clear the raised knee before it folds.
    p[C.off] += .248 * smooth(14.28,15.09,t) * (1-smooth(15.96,16.6,t));
    p[C.off] += .08 * smooth(12.71,13.05,t) * (1-smooth(13.2,13.85,t));
    // Empty hands hang outside the hip plates.
    const drop = smooth(12.35,13.02,t);
    p[C.main] -= 0.092 * drop;
    p[C.off] += 0.086 * drop;
  },
  hold: [[0, 'standard', { at: KING_POLE, tip: [0, 1, 0], edge: YARD }], [0.001, 'bossSword', 'R'], ...FALL], keys: [
  // the last of his strength goes into the point of the sword
  [0, { elbowR: 8, hips: [-0.03, -0.17, -0.12], hipsR: [-20, 8, 4], torso: [-26, 14, 8], head: [-14, 18, 6], ...lean(1.10, 0.415, -0.20, -0.10), off: [0.30, -0.36, 0.20], offTip: [0, 0.2, 1], offEdge: [0.1, -1, 0.3], offFree: 0.5, offRoot: 0, curlL: 0.3, look: 0, breath: 1.6, footL: FL, footR: [-0.17, -0.42, 0, -24, 26], slide: 0 }],
  [0.21, { footR: [-.16,-.44,.075,-12,29] }],
  [0.40, { footR: [-.16,-.44,.072,-12,43], hips: [0.02, -0.190, -0.05], hipsR: [-14, 16, 0], torso: [-16, 30, 0], head: [-6, 40, 2], ...lean(1.04) }],
  [0.53, { footR: [-.16,-.44,0,-12,48] }],
  [0.59, { footL: FL }], [0.74, { footL: [.16,.226,.053,9,3] }],
  [0.95, { footL: FL, elbowR: 4, hips: [0.01, -0.285, -0.03], hipsR: [-8, 20, 1], torso: [-10, 42, 2], head: [-4, 48, 3], ...lean(0.99), ...PALM, footR: FR }],
  [1.25, { hips: [0, -0.317, -0.03], torso: [-9, 47, 4], head: [-3, 54, 5], ...lean(0.975) }],
  [1.70, { elbowR: 0, hips: [0.005, -0.290, -0.03], torso: [-11, 43, 2], head: [-4, 49, 4], ...lean(0.985) }],
  [2.50, { elbowR: -5, hips: [-0.005, -0.310, -0.035], torso: [-9, 47, 4], head: [-2, 54, 5], ...lean(0.98) }],
  [3.30, { elbowR: -15, hips: [0, -0.300, -0.03], torso: [-10, 45, 3], head: [-3, 50, 4], ...lean(0.98) }],
  // up, by habit: the shoulders set first, then the leg
  [3.75, { elbowR: 2, hips: [0.02, -0.255, 0.02], hipsR: [-8, 24, 0], torso: [-8, 45, 1], head: [-2, 40, 1], ...lean(0.98), off: PALM.off, shrugR: 8, shrugL: 6 }],
  [4.35, { elbowR: 9, hips: [0.03, -0.145, 0.03], hipsR: [-10, 22, -1], torso: [-10, 38, 0], head: [-3, 24, 0], ...lean(1.02), off: [0.19, 0.655, 0.335], footR: [-0.16, -0.44, 0, -12, 40] }],
  [4.75, { elbowR: 14, hips: [0.02, -0.125, 0.025], hipsR: [-12, 20, 1], torso: [-13, 34, 3], head: [-6, 20, 2], ...lean(1.03) }],
  [5.02, { elbowR: 9, hips: [0.03, -0.135, 0.03], torso: [-10, 37, -1], head: [-3, 24, -1], ...lean(1.02), off: [0.19, 0.655, 0.335] }],
  // it does not come
  [5.35, { elbowR: -12, hips: [0, -0.285, -0.03], hipsR: [-8, 20, 2], torso: [-10, 46, 5], head: [-4, 46, 6], ...lean(0.98), off: PALM.off, shrugR: 0, shrugL: 0, footL: FL, footR: FR }],
  [5.60, { elbowR: -4, hips: [0, -0.320, -0.035], torso: [-9, 50, 5], head: [-2, 58, 6], ...lean(0.97) }],
  [6.35, { elbowR: -8, hips: [0, -0.305, -0.03], torso: [-9, 47, 4], head: [-1, 52, 4] }],
  // boots, knees, the hand on the hilt; the hat
  [6.80, { torso: [-7, 41, 3], head: [3, 22, 2], breath: 1.2 }],
  [7.35, { elbowR: -22, hips: [0, -0.295, -0.03], torso: [-6, 36, 2], head: [0, -2, 0], ...lean(0.985) }],
  [9.90, { elbowR: -14, hips: [0, -0.297, -0.03], torso: [-5, 35, 1], head: [0, -4, 2], ...lean(0.985), breath: 0.8 }],
  // he takes the point out of the mud and turns it across himself, on his own two feet; holds it there a moment, the way one hands a thing over; and opens his hand
  [10.45, { elbowR: -14, hips: [0, -0.240, -0.02], hipsR: [-4, 16, 0], torso: [2, 30, 0], head: [0, 20, 0], main: [-0.14, 0.98, 0.58], tip: [0.14, -1, 0.12], edge: [0, 0.12, 1] }],
  [11.10, { elbowR: 0, hips: [0, -0.170, -0.02], hipsR: [0, 14, 0], torso: [4, 32, 0], head: [0, 12, 0], main: LET.main, tip: LET.tip, edge: LET.edge }],
  [11.45, { hips: [0, -0.165, -0.02], torso: [4, 33, 0], head: [0, 14, 0], main: LET.main, tip: LET.tip, edge: LET.edge, curlR: 0.95 }],
  [11.60, { main: LET.main, tip: LET.tip, edge: LET.edge, curlR: 0.55 }], [11.75, { curlR: 0.1 }],
  [12.15, { hips: [0, -0.175, -0.02], hipsR: [0, 15, 0], torso: [3, 36, 0], head: [0, 34, 0], main: LET.main, tip: LET.tip, edge: LET.edge, mainRoot: 1, curlR: 0.15 }],
  // nothing in his hands, and he stands. One look. He could stay like this
  [12.70, { hips: [0, -0.150, -0.02], hipsR: [-4, 6, 0], torso: [0, 14, 0], head: [0, 4, 0], mainRoot: 0, main: [-0.30, -0.54, 0.16], mainFree: 0.8, tip: [0, 0, 1], edge: [0, -1, 0], curlR: 0.3, elbowR: 0, footL: FL, footR: [-0.16, -0.44, 0, -12, 34], ...PALM }],
  [13.05, { hips: [0.01, -0.130, -0.03], hipsR: [-6, 0, 0], torso: [-3, -4, 0], head: [0, -8, 0], main: [-0.27, -0.60, 0.05], footR: [-0.16, -0.44, 0, -12, 26], offRoot: 0, off: [0.27, -0.58, 0.07], offTip: [0, -0.2, 1], offEdge: [0, -1, 0], offFree: 0.8 }],
  [13.62, { hips: [0.01,-.114,-.028], hipsR: [-5,0,0], torso: [-3,-6,0], head: [0,-8,0], main: [-.285,-.661,.052], off: [.286,-.658,.064], footR: [-.16,-.44,0,-12,26], footL: FL, kneeR: 0, kneeL: 0, kneelR: 0, kneelL: 0, curlR: .22, curlL: .25 }],
  // Drop the weight through the right knee. The ribs and the helm arrive after it.
  [14.05, { hips: [.017,-.137,-.03], torso: [-3,-5,0], head: [0,-7,0], breath: .72 }],
  [14.52, { hips: [.021,-.294,-.066], hipsR: [-6,6,2], torso: [-3,11,2], head: [0,1,0], footR: [-.16,-.44,0,-12,58], kneelR: .46, off: [.316,-.614,.195] }],
  [14.92, { hips: [-.012,-.47,-.096], hipsR: [-4,10,4], torso: [-4,16,3], head: [0,8,0], footR: [-.16,-.44,0,-12,82], main: [-.31,-.65,.138], off: [.34,-.605,.204], kneelR: .95 }],
  [15.02, { hips: [-.032,-.505,-.107], hipsR: [-4,11,5], kneelR: 1, footR: [-.16,-.44,0,-12,82] }],
  [15.06, { hips: [-.049,-.508,-.11], torso: [-4,24,4], head: [0,22,1], main: [-.308,-.678,.159], off: [.347,-.61,.245], curlR: .067, curlL: .09, footL: FL }],
  // Let the first knee take his weight before the other boot leaves the mud.
  [15.34, { hips: [-.166,-.455,-.048], hipsR: [-6,7,11], torso: [-3,17,9], head: [-1,16,1], footL: [.16,.226,0,9,24], main: [-.294,-.661,.161], off: [.38,-.576,.308], breath: .37, kneeL: 9 }],
  [15.45, { footL: [.16,.226,.026,9,32] }],
  [15.62, { hips: [-.198,-.452,-.051], hipsR: [-5,8,11], torso: [-2,18,10], footL: [.184,.063,.062,13,41], kneelL: 0, kneeL: 17 }],
  [15.83, { hips: [-.192,-.46,-.076], hipsR: [-4,8,10], torso: [-2,19,9], footL: [.186,-.245,.069,13,66], main: [-.303,-.655,.15], off: [.346,-.62,.193], kneeL: 9, kneelL: .03 }],
  [16.0, { hips: [-.149,-.473,-.09], hipsR: [-2,8,6], torso: [-1,19,5], footL: [.16,-.44,.034,12,81], kneeL: 1, kneelL: .65 }],
  [16.29, { hips: [0,-.504,-.10], hipsR: [0,8,0], torso: [0,23,0], head: [0,19,0], footL: [.16,-.44,0,12,82], kneeL: 0, kneelL: 1, main: [-.305,-.67,.138], off: [.307,-.669,.148] }],
  [16.44, { hips: [0,-.508,-.105], torso: [0,26,0], head: [0,26,0], breath: .29 }],
  // Empty hands. The last motion is a bow.
  [16.66, { hips: [0,-.504,-.10], hipsR: [0,10,0], torso: [0,25,0], head: [0,28,0], main: [-.302,-.683,.091], off: [.306,-.678,.082] }],
  [17.42, { hips: [0,-.517,-.113], hipsR: [0,15,0], torso: [0,44,0], head: [0,66,0], main: [-.291,-.676,.07], off: [.292,-.67,.074], curlR: .03, curlL: .04 }],
  [17.67, { torso: [0,45,0], head: [0,70,0], breath: .22 }],
  [19.35, { torso: [0,44.4,0], head: [0,69,0], breath: .13 }],
  [22.94, { torso: [0,45.2,0], head: [0,70.5,0], breath: .05 }],
  [25.6, { torso: [0,45.6,0], head: [0,71,0], breath: 0 }],
] };
export const KNEEL: ClipBook = { kneelKing };
