// The ash turns about the iron in the mud. He goes to it, first to
// catch the fall and then round the other side to get his shoulder under it.
import { PLAYER_COMMON } from '../../../core/moves.ts';
import { sampleRoot, type ClipBook, type ClipDef } from '../../clip.ts';
import { DEG } from '../../math.ts';
import type { Key } from '../../pose.ts';
import type { V3 } from '../../skeleton.ts';
import { plantedBanner } from './story.ts';

const { footL, footR, ...held } = plantedBanner;
const edge: V3 = [0, 0, 1];
const lean = (degrees: number): V3 => {
  const a = degrees * DEG, r = Math.sin(a);
  return [-r * Math.cos(Math.PI / 8), Math.cos(a), r * Math.sin(Math.PI / 8)];
};
const falling = lean(14);
const planted = 1.162; // 18.8 cm of the 1.35 m butt is buried.
const at: V3 = [planted * falling[0], planted * falling[1], .46 + planted * falling[2]];

// Measured along the shaft from its pivot at the mud line. The
// captain's second grip was .75 m below the origin. Take a shorter
// purchase on the leather between the two rope collars. The left hand
// sits 14.7 cm above the right. Compute these keys once at load.
function plant(t: number, angle: number, right: number, left: number): [number, Key] {
  const root = [0, 0], tip = lean(angle);
  sampleRoot(PLAYER_COMMON.catchBanner, t, root);
  return [t, {
    main: [tip[0] * right - root[1], tip[1] * right, .46 + tip[2] * right - root[0]],
    tip, edge, slide: right - planted, offSlide: left - planted + .75,
  }];
}
const noLead = { hips: 0, torso: 0, head: 0 };
const catchBanner: ClipDef = {
  stance: 'none', lead: noLead, fade: .16,
  // Twenty-seven additions of 1/60 end one rounding step short of .45.
  hold: [[0, 'standard', { at, tip: falling, edge }], [.45 - Number.EPSILON, 'standard', 'R']],
  feet: {
    R: [[.105, .405, -.265, .285, -27, .086], [2.415, 3.02, .142, .2095, -14, .086]],
    L: [[.57, .81, .106, -.122, 5, .048], [1.70, 2.15, .382, .2795, 12, .092]],
    heelL: [[0, 0], [.34, 0], [.56, 16], [.685, 0], [1.43, 0], [1.7, 26], [1.94, 0]],
  },
  keys: [
    // Draw the boot back in a hook so neither knee nor toe sweeps
    // through the planted iron as he crosses behind it.
    [0, { footR: [-.12, -.05, 0, -17, 0] }],
    [.105, { footR: [-.12, -.05, 0, -17, 8] }],
    [.21, { footR: [-.193, .043, .079, -22, 23] }],
    [.31, { footR: [-.246, .226, .074, -26, 0] }],
    [.405, { footR: [-.265, .285, 0, -27, -7] }],
    [.49, { footR: [-.265, .285, 0, -27, 0] }],
    [2.25, { footR: [-.35, .166, 0, -27, 0] }],
    [2.45, { footR: [-.401, .132, .019, -27, 5] }],
    [2.57, { footR: [-.373, -.033, .046, -18, 5] }],
    [2.72, { footR: [-.211, -.195, .045, -2, 6] }],
    [2.84, { footR: [-.128, -.166, .044, 0, -3] }],
    [2.966, { footR: [-.107, -.034, .023, -12, -8] }],
    [3.02, { footR: [-.106, -.027, 0, -14, -6] }],
    [3.105, { footR: [-.12, -.04, 0, -14, 0] }],
    [0, { look: 0, head: [-17, 4, 0], mainRoot: 1, main: [-.24, .81, .022], breath: .52 }],
    [.105, { hips: [.054, -.067, .006], hipsR: [-6, 6, 2], torso: [1, 13, 1], head: [-22, 9, 2], main: [-.267, .818, .109], off: [.258, -.53, .103], curlR: .18 }],
    [.235, { hips: [.006, -.083, .055], hipsR: [7, 8, -3], torso: [5, 18, 3], head: [-24, 14, 1], main: [-.319, .952, .347], tip: [-.25, .9, .35], edge, mainFree: .32, off: [.224, -.399, .237], curlL: .19, elbowR: 4 }],
    [.365, { hips: [-.06, -.096, .115], hipsR: [11, 9, -5], torso: [-5, 19, 4], head: [-20, 12, 1], main: [-.312, 1.094, .527], tip: falling, edge, mainFree: 0, off: [.145, -.227, .356], offTip: [-.35, .9, .23], offEdge: [-.28, 0, 1], offFree: .27, curlR: .08, curlL: .12, shrugR: 4 }],
    [.45, { hips: [-.115, -.109, .16], hipsR: [7, 10, -4], torso: [-14, 19, 6], head: [-19, 9, 1], off: [.039, -.082, .385], offFree: 0, attach: 0, curlR: .51, breath: .1 }],
    plant(.45, 14, 1.16, 1.307),
    [.555, { hips: [-.157, -.133, .192], hipsR: [-2, 11, -1], torso: [-23, 19, 9], head: [-20, 5, 1], off: [.007, -.028, .412], offTip: falling, offEdge: edge, attach: .44, elbowR: 11, shrugR: -2, shrugL: 3, curlR: .57, curlL: .09 }],
    plant(.55, 15.5, 1.16, 1.307),
    [.65, { hips: [-.173, -.164, .207], hipsR: [-9, 11, 2], torso: [-28, 19, 11], head: [-22, 7, 2], attach: 1, curlL: .51, elbowL: -12, kneeR: 7 }],
    plant(.65, 18.3, 1.16, 1.307),
    [.805, { hips: [-.182, -.223, .184], hipsR: [-14, 14, 4], torso: [-30, 23, 13], head: [-24, 12, 4], shrugL: 8, elbowR: 16, kneeR: 11 }],
    plant(.81, 22.4, 1.12, 1.267),
    [.987, { hips: [-.174, -.26, .14], hipsR: [-15, 15, 5], torso: [-32, 26, 15], head: [-23, 20, 6], shrugR: 4, shrugL: 10, elbowL: -12, kneeR: 14 }],
    plant(1.025, 24.2, 1.095, 1.242),
    // He sets his back and extends the loaded leg before the tip moves.
    [1.185, { hips: [-.147, -.228, .134], hipsR: [-12, 13, 3], torso: [-30, 26, 14], head: [-20, 22, 5], shrugR: 1, elbowR: 8, breath: .24 }],
    plant(1.25, 23.55, 1.095, 1.242),
    [1.505, { hips: [-.126, -.167, .161], hipsR: [-5, 10, -1], torso: [-25, 20, 9], head: [-16, 14, 2], shrugL: 4, kneeR: 9, elbowL: 5 }],
    plant(1.55, 20.1, 1.095, 1.242),
    [1.765, { hips: [-.132, -.14, .167], hipsR: [-5, 7, -3], torso: [-20, 14, 4], head: [-13, 5, 0], shrugL: -1, shrugR: -2, elbowR: 1 }],
    plant(1.78, 16.7, 1.095, 1.242),
    [2.02, { hips: [-.047, -.126, .128], hipsR: [-12, 6, 0], torso: [-20, 10, 1], head: [-10, -5, -2], kneeR: 5, elbowL: 0 }],
    plant(2.02, 13.5, 1.095, 1.242),
    [2.24, { hips: [.064, -.13, .096], hipsR: [-15, 5, 2], torso: [-24, 6, -2], head: [-9, -8, -2], shrugR: 1, curlL: .46 }],
    plant(2.24, 10.35, 1.095, 1.242),
    [2.45, { hips: [.114, -.101, .018], hipsR: [-10, 3, 4], torso: [-21, 3, -4], head: [-8, -10, -1], attach: 1, curlL: .35, elbowR: 0, kneeR: -7, off: [-.195, .008, .286] }],
    plant(2.46, 7, 1.105, 1.242),
    [2.65, { hips: [.112, -.081, -.001], hipsR: [-6, 4, 3], torso: [-12, 2, -4], head: [-7, -10, 0], attach: .12, kneeR: -14, curlL: .19, off: [-.035, -.062, .313], offTip: [-.42, .82, .53], offEdge: [-.6, -.35, .61], offFree: .31, shrugL: 0 }],
    plant(2.67, 4.45, 1.193, 1.242),
    [2.88, { hips: [.067, -.063, -.004], hipsR: [-1, 3, 2], torso: [-4, 1, -2], head: [-6, -9, 1], kneeR: -8, off: [.18, -.241, .25], offFree: .64, attach: 0, offSlide: 0, shrugR: 4 }],
    plant(2.9, 1.9, 1.29, planted - .75),
    [3.21, { kneeR: 0, hips: [-.006, -.029, .01], hipsR: [6, 0, -2], torso: [4, -3, 1], head: [-3, -9, 0], main: [-.209, 1.3488, .2294], tip: [.039, 1, .014], slide: held.slide, off: [.284, -.51, .117], offFree: .76, offTip: [-.15, -.15, 1], offEdge: [0, -1, -.1], curlL: .32, breath: .42 }],
    [3.5, { hips: [-.03, -.048, .004], hipsR: [7, 2, -1], torso: [4, 4, 3], head: [-1, 3, 1], main: [-.2526, 1.3491, .2577], tip: [.007, 1, .035], off: [.266, -.562, -.018], shrugR: -4, curlR: .47, breath: .98 }],
    [3.91, { hips: [-.018, -.033, -.006], torso: [3, 2, 2], head: [4, 12, 1], main: [-.2296, 1.3491, .2456], tip: [.024, 1, .026], off: [.243, -.558, .066], curlL: .37, shrugR: 1 }],
    [4.5, { ...held, shrugR: 0, curlL: .38 }],
  ],
};

// Heel strike on the right, the left still on its toes. Shoulder and
// wrist follow the ribs. The yard follows the wrist a little later.
function stride(phase: number): Key {
  const p = phase * Math.PI * 2;
  const shift = Math.sin(p - .13), reach = Math.cos(p - .32);
  const step = Math.cos(2 * p - .36), arm = Math.cos(p - .64);
  const pitch = (35 + 1.2 * Math.sin(2 * p - .91)) * DEG;
  const yaw = (5.5 + 2.3 * Math.cos(p - .91)) * DEG;
  return {
    hips: [-.009 - .043 * shift, -.047 - .022 * step, .006 - .006 * Math.sin(2 * p)],
    hipsR: [1 + 8 * Math.cos(p), 5.5 + step, -3.4 * shift],
    torso: [2 - 5 * reach, 8.5 + 1.1 * step, -3 + 2.6 * Math.sin(p - .42)],
    head: [.7 - 1.2 * arm, 5.5 + .68 * Math.cos(2 * p - .78), -1.4 + .76 * shift],
    main: [-.232 - .009 * arm, -.074 - .012 * Math.sin(p - .33) - .012 * Math.sin(2 * p - .74), .442 - .019 * reach],
    tip: [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)],
    edge: [0, 1, .7], slide: -.17, mainRoot: 0, mainFree: 0, curlR: .51, elbowR: 4, shrugR: -5 + 1.5 * reach,
    off: [.26 - .025 * arm, -.612 + .035 * arm * arm + .024 * arm, .027 + .161 * arm],
    offFree: .9, curlL: .38, shrugL: -3 + 2 * reach, attach: 0, look: 0, breath: .44,
  };
}

const shoulderBanner: ClipDef = {
  stance: 'none', lead: noLead, from: false, fade: .22,
  hold: [[0, 'standard', 'R']],
  start: { L: [.12, .03, 12], R: [-.12, -.04, -14] },
  feet: {
    R: [[2.445, 2.975, -.061, .7175, -6, .088]],
    heelR: [[0, 0], [2.23, 0], [2.44, 17], [2.64, 0], [2.88, 0], [2.975, -9], [3, -7]],
    heelL: [[0, 0], [2.77, 0], [3, 24]],
  },
  keys: [
    [0, { ...held, offTip: [-.15, -.15, 1], offEdge: [0, -1, -.1], kneeR: 0, offSlide: 0, shrugR: 0, shrugL: 0, elbowR: 0, elbowL: 0, curlL: .38 }],
    [.46, { hips: [-.015, -.029, .004], torso: [2, -1, 1], head: [0, -3, -1], breath: .68 }],
    [.74, { kneeR: -9, hips: [-.011, -.04, -.008], hipsR: [4, 2, -1], torso: [-6, 3, 2], head: [-1, -2, 0], main: [-.236, 1.306, .2497], slide: .145, curlR: .34, off: [.197, -.485, .183], offFree: .49, curlL: .21, attach: 0 }],
    [.985, { kneeR: -17, hips: [.001, -.088, -.071], hipsR: [-4, 6, 1], torso: [-21, 8, -3], head: [-12, 10, 1], main: [-.239, 1.152, .2451], slide: -.009, off: [-.121, -.113, .286], offTip: [0, 1, 0], offEdge: edge, offSlide: .897, attach: .41, offFree: 0, curlL: .11, elbowR: 10, elbowL: 19, shrugR: -4, breath: .1 }],
    [1.104, { kneeR: -22, hips: [.003, -.125, -.087], hipsR: [-7, 8, 2], torso: [-24, 12, -3], head: [-13, 12, 2], main: [-.24, 1.108, .2437], slide: -.053, attach: 1, curlL: .48, curlR: .57, shrugL: 2 }],
    [1.19, { hips: [-.002, -.081, -.068], hipsR: [-5, 6, 2], torso: [-23, 10, -3], head: [-18, 16, 2], main: [-.24, 1.108, .2437], slide: -.053, tip: held.tip, edge, shrugR: -8, shrugL: -4 }],
    // The spike breaks free. Arrest the pull before letting the yard tip back.
    [1.315, { kneeR: -13, hips: [-.018, -.02, -.012], hipsR: [1, 0, -2], torso: [-15, -4, -1], head: [-14, 6, 1], main: [-.245, 1.365, .256], tip: [.012, 1, .033], slide: -.053, shrugR: 9, shrugL: 6, elbowR: 19 }],
    [1.435, { kneeR: 0, hips: [-.021, -.042, -.005], torso: [-13, -5, -2], head: [-9, -3, -2], main: [-.293, 1.403, .289], tip: [-.081, 1, -.012], slide: -.053, shrugR: 8, shrugL: 5, curlL: .38, attach: 1 }],
    [1.61, { hips: [-.014, -.06, -.016], hipsR: [0, 4, -2], torso: [-10, 1, -5], head: [-4, 0, -3], main: [-.328, 1.348, .338], tip: [-.18, .97, -.201], off: [-.027, .105, .365], offTip: [-.368, .913, .201], offEdge: [-.52, .05, 1], offFree: .17, attach: .18, offSlide: .897, curlL: .11, elbowR: 15, elbowL: 4, shrugR: 4, shrugL: 1 }],
    [1.84, { hips: [-.003, -.046, .002], hipsR: [3, 4, -2], torso: [-1, 2, -6], head: [-1, 4, -4], main: [-.295, 1.349, .41], tip: [-.139, .884, -.446], off: [.159, -.064, .335], offFree: .58, attach: 0, offSlide: 0, slide: -.133, elbowL: 0, shrugR: 0, shrugL: -2 }],
    [2.055, { hips: [.026, -.034, .017], torso: [6, 4, -6], head: [2, 6, -4], main: [-.26, 1.408, .467], tip: [-.101, .703, -.704], edge: [0, 1, .7], slide: -.17, off: [.265, -.362, .174], offFree: .87, elbowR: 7, curlL: .26, mainRoot: 1 }],
    // Transfer the grip from ground coordinates to the moving shoulder.
    [2.17, { main: [-.255, 1.015, .477], mainRoot: .75, tip: [-.093, .604, -.791], shrugR: -1 }],
    [2.26, { hips: [.066, -.064, .019], hipsR: [0, 6, 1], torso: [8, 11, -3], head: [2, 9, -2], main: [-.249, .538, .464], mainRoot: .43, tip: [-.079, .545, -.835], off: [.266, -.572, .041], offTip: [-.15, -.15, 1], offEdge: [0, -1, -.1], shrugR: -8, elbowR: 3, breath: .31 }],
    [2.345, { main: [-.237, .177, .458], mainRoot: .17, tip: [-.063, .558, -.827] }],
    [2.45, { hips: [.081, -.054, .04], hipsR: [0, 5, 2], torso: [7, 8, -5], head: [1, 8, -2], main: [-.225, -.07, .454], mainRoot: 0, off: [.281, -.604, -.043], tip: [-.046, .584, -.81], shrugR: -5, curlL: .38 }],
    [2.73, { hips: [.043, -.037, .04], hipsR: [5, 5, 3], torso: [4, 8, -6], head: [0, 5, -2], main: [-.228, -.069, .451], tip: [-.058, .592, -.804], off: [.283, -.602, -.06] }],
    [3, stride(0)],
  ],
};

const carryBanner: ClipDef = {
  stance: 'none', lead: noLead, fade: 0, from: false,
  hold: [[0, 'standard', 'R']],
  start: { L: [.094, -.3745, 12], R: [-.087, .313, -6] },
  feet: {
    L: [[.055, .525, .094, 1.0005, 12, .085]],
    R: [[.605, 1.075, -.087, 1.688, -6, .085]],
    heelL: [[0, 24], [.055, 31], [.22, 1], [.42, 0], [.525, -9], [.61, 0], [.906, 0], [1.1, 24]],
    heelR: [[0, -7], [.06, 0], [.356, 0], [.55, 24], [.605, 31], [.77, 1], [.97, 0], [1.075, -9], [1.1, -7]],
  },
  keys: Array.from({ length: 16 }, (_, i) => [i * 1.10 / 16, stride(i / 16)]),
};

export const ENDING: ClipBook = { catchBanner, shoulderBanner, carryBanner };
