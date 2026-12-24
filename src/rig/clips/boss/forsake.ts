// A hand that still catches what it wanted to let go.
import type { ClipDef } from '../../clip.ts';
import { C, type Key } from '../../pose.ts';
import type { V3 } from '../../skeleton.ts';
import { smooth } from '../../math.ts';
import { STANCES } from '../../stances.ts';
import { curve } from './performance.ts';
import { lower, rise, fold } from './samples.ts';
import { POLE, slid } from './hear.ts';
import { drop, follow, track, upright } from './standard.ts';

type Keys = ClipDef['keys'];
const first = drop(6.2,6.9,20,.30,8.4);
const second = drop(9.4,10.3,40,.35,12.6);
const last = drop(19.6,20.8,12,.133,23.2);
const lift = (y: number, x=0, z=0): V3 => [POLE[0]+x,y,POLE[1]+z];
const plant: Key = { ...slid(.18), tip: [0,1,0], edge: [0,0,1], elbowR: -6, curlR: .94 };
const dropHand = (y: number,x=0,z=0): Key => ({ main: lift(y,x,z), slide: 0 });
const { footL: _l, footR: _r, ...guard } = STANCES.p2.idle;
const sword: Key = { main: [.205,.96,.51], tip: [-.10,-1,.16], edge: [-1,.10,0], mainRoot: 1, slide: 0 };
const stand: Key = { hips: [-.068,-.092,-.028], hipsR: [-12,8,0], torso: [-15,18,6], head: [-32,30,4] };

const spent: Keys = [
  [0, { look: 0, breath: .52, mainRoot: 0, slide: 0, offRoot: 0, elbowR: 0, elbowL: 0, shrugR: 0, offSlide: 0 }],
  [.39, { hips: [-.044,-.09,-.05], torso: [-11,20,-2], head: [-22,14,-2], main: [-.426,-.22,.176], off: [.32,-.59,.143] }],
  [.89, { hips: [-.033,-.05,-.052], hipsR: [-9,3,1], torso: [-4,11,4], head: [-32,24,1], main: [-.41,.586,.12], mainRoot: .74, tip: [-.026,1,.016], edge: [.13,0,1], slide: .14, shrugR: 6 }],
  [1.34, { hips: [-.052,-.073,-.032], torso: [-7,15,8], ...plant, main: lift(.947), shrugR: 8, off: [.342,-.65,.105], breath: 0 }],
  [1.65, { ...plant, hips: [-0.027,-0.13,-0.051], torso: [-10,19,4], head: [-29,31,6], shrugR: 6 }],
  [1.95, { hips: [-0.026,-0.153,-0.055], hipsR: [-12,9,3], torso: [-8,24,5.5], head: [-24,41,9], shrugR: 10, shrugL: -12, off: [.269,-.672,.18], curlL: .26, kneeR: -4 }],
  [2.2, { hips: [-0.027,-0.14,-0.045], torso: [-10,23,6], head: [-25,39,8], ...dropHand(.798), shrugR: 8, curlR: .9 }],
];

const rope: Keys = [
  // Two short yanks against the binding, then a wrench with the other hand.
  [2.46, { hips: [-.058,-.113,-.062], hipsR: [-7,7,2], torso: [-8,19,6], ...dropHand(.824,.025,-.012), elbowR: 5, curlR: .4, shrugR: -3 }],
  [2.57, { hips: [-.06,-.12,-.058], torso: [-9,21,7], head: [-37,36,4], ...dropHand(.815,.018,-.009), curlR: .61 }],
  [2.89, { hips: [-.076,-.15,-.042], torso: [-13,24,11], ...dropHand(.789), elbowR: -10, shrugR: 8, curlR: .86 }],
  [3.22, { hips: [-0.021,-0.092,-0.063], hipsR: [-1,4,0], torso: [0,14,1], head: [-35,24,1], ...dropHand(.845,.038,-.021), elbowR: 18, shrugR: -4, curlR: .17, off: [.296,-.568,.128] }],
  [3.34, { hips: [-.012,-.089,-.057], torso: [5,11,-2], ...dropHand(.827,.03,-.018), elbowR: 14, curlR: .43 }],
  [3.68, { hips: [-0.02,-0.13,-0.062], hipsR: [-8,8,0], torso: [-19,19,4], head: [-38,34,6], ...dropHand(.79,.006), elbowR: -6, off: [.096,-.335,.346], offFree: .27, offTip: [-.4,.7,-.1], offEdge: [-1,-.3,-.3], curlL: .16, shrugR: 7, kneeR: -15 }],
  [4.09, { hips: [0.021,-0.17,-0.071], hipsR: [-19,13,2], torso: [-41,17,1], head: [-57,42,2], ...dropHand(.798), off: [-0.228,0.875,0.242], offRoot: 1, offFree: .05, offTip: [-.4,1,.15], offEdge: [-.6,-.2,-1], elbowL: 11, curlL: .19 }],
  [4.34, { hips: [0.026,-0.189,-0.071], torso: [-42,16,1], off: [-0.32,0.867,0.132], curlL: .86, ...dropHand(.798), elbowR: -4, curlR: .72, kneeR: -20 }],
  [4.59, { hips: [0.019,-0.154,-0.071], torso: [-40,16,1], off: [-0.32,0.887,0.127], curlL: .9, ...dropHand(.821,.011,-.006), elbowR: 1, curlR: .39 }],
  [4.94, { hips: [0.005,-0.145,-0.071], hipsR: [-19,6,1], torso: [-37,15,0], head: [-54,38,4], off: [-0.317,0.889,0.127], ...dropHand(.832,.018,-.009), shrugR: -3, curlR: .13 }],
  [5.18, { hips: [0.023,-0.101,-0.082], hipsR: [-10,2,-2], torso: [-19,11,-3], head: [-42,20,-1], off: [-.157,.997,.247], curlL: .74, ...dropHand(.966,.068,-.089), elbowR: 13, curlR: .1 }],
  [5.52, { hips: [0.025,-0.066,-0.076], torso: [-9,8,-3], head: [-33,24,-3], ...dropHand(.883,.062,-.049), off: [.133,.808,.274], offFree: .46, curlL: .46, kneeR: -4 }],
  [6.12, { ...stand, ...dropHand(.807,.004,-.005), elbowR: 0, curlR: .29, off: [.29,.631,.171], offTip: [-.2,.1,1], offEdge: [0,-1,.1], offFree: .82, curlL: .31, elbowL: -6, hips: [0.032,-0.11,0.009], torso: [-6,16,2] }],
];

const catches: Keys = [
  // The first time he only needs to take a step. The loose arm swings back.
  [6.36, { hips: [0.044,-0.102,0.016], hipsR: [-5,6,0], torso: [-5,15,2], head: [-31,26,2], ...dropHand(.807,.034,-.034), curlR: .09 }],
  [6.59, { hips: [0.006,-0.121,0.031], hipsR: [-13,9,2], torso: [-11,18,5], head: [-39,24,3], ...dropHand(.791,.068,-.073), shrugR: -4, off: [.282,.65,.169] }],
  [6.83, { hips: [-0.078,-0.15,0.05], hipsR: [-14,9,3], torso: [-21,23,9], head: [-33,26,5], ...dropHand(.764,.01,-.018), elbowR: 5, shrugR: 2, off: [.293,.718,.056], curlR: 0.32 }],
  [6.9, { ...dropHand(.755), curlR: 0.56 }],
  [7.04, { hips: [-0.113,-0.183,0.072], torso: [-24,28,11], head: [-31,30,4], ...dropHand(.755), curlR: 0.98, shrugR: 7, off: [.357,.744,-.043] }],
  [7.24, { hips: [-.134,-.219,.084], hipsR: [-17,12,3], torso: [-26,32,11], head: [-34,37,5], ...dropHand(.755), elbowR: -2, off: [.371,.731,-.057], kneeR: -12 }],
  [7.69, { hips: [-0.105,-0.125,0.071], hipsR: [-16,5,2], torso: [-24,23,8], head: [-31,32,7], ...dropHand(.756), off: [.308,.679,.049], shrugR: -1 }],
  [8.2, { hips: [-0.03,-0.074,-0.005], hipsR: [-12,5,2], torso: [-8,11,4], head: [-28,25,6], ...dropHand(.765), off: [.272,.662,.2], curlR: .88, kneeR: -8 }],
  [8.6, { hips: [-0.021,-0.099,-0.001], torso: [-7,15,4], head: [-31,33,7], ...dropHand(.76), elbowR: 3, shrugR: 2, off: [.289,.623,.147], curlR: .9 }],
  [9.13, { hips: [-0.015,-0.09,0.003], torso: [-6,11,2], head: [-28,30,4], ...dropHand(.75), curlR: .31 }],
  [9.4, { hips: [-0.018,-0.098,0.01], torso: [-7,13,2], head: [-29,27,4], ...dropHand(.743,.01,-.009), curlR: .09, off: [.302,.646,.133], kneeR: -13 }],
  [9.75, { hips: [-0.088,-0.122,0.058], hipsR: [-14,7,1], torso: [-20,18,4], head: [-36,24,4], ...dropHand(.722,.074,-.123), off: [.269,.68,.238] }],
  // The back heel peels up. His left hand takes the shaft above the right.
  [9.96, { hips: [-0.109,-0.162,0.064], hipsR: [-19,12,2], torso: [-31,22,5], head: [-48,24,2], ...dropHand(.697,.071,-.149), off: [.066,.759,.347], offFree: .51, curlL: .16, elbowL: 9, offSlide: .542, kneeR: -23 }],
  [10.15, { hips: [-0.117,-0.245,0.071], hipsR: [-28,16,4], torso: [-48,33,8], head: [-51,31,2], ...dropHand(.661,.028,-.063), off: [-.224,.762,.483], attach: .17, offFree: .13, elbowR: 8, shrugL: 6, shrugR: 4 }],
  [10.3, { hips: [-0.126,-0.345,0.08], hipsR: [-25,19,4], torso: [-57,43,11], head: [-46,39,6], ...dropHand(.65), attach: 1, offSlide: .546, offFree: 0, curlR: .72, curlL: .63, elbowL: 7, kneeR: -27 }],
  [10.44, { hips: [-0.134,-0.414,0.1], torso: [-61,48,11], head: [-47,47,8], ...dropHand(.65), curlR: 1, curlL: 1, shrugL: 9, shrugR: 7 }],
  [10.66, { hips: [-0.133,-0.431,0.118], hipsR: [-27,22,4], torso: [-59,52,13], head: [-52,52,8], ...dropHand(.65), elbowR: 3, elbowL: 3, offSlide: .546, kneeR: -29 }],
  [10.93, { hips: [-0.124,-0.403,0.107], torso: [-56,49,10], head: [-54,49,6], ...dropHand(.65), shrugR: 2, shrugL: 5 }],
  [11.25, { hips: [-0.119,-0.319,0.071], hipsR: [-26,16,5], torso: [-43,42,6], head: [-47,42,5], ...dropHand(.65), elbowL: -7, kneeR: -26 }],
  [11.76, { hips: [-0.044,-0.193,0.012], hipsR: [-22,12,3], torso: [-31,21,2], head: [-45,32,3], ...dropHand(.665), offSlide: .563, elbowR: -4, shrugL: 0, kneeR: -21 }],
  [12.07, { hips: [-0.024,-0.14,0.005], hipsR: [-18,8,4], torso: [-27,19,3], head: [-45,32,4], ...dropHand(.689), offSlide: .581, off: [-.303,.88,.121], attach: 1, curlL: .79 }],
  [12.36, { hips: [-0.018,-0.159,-0.022], torso: [-22,18,4], head: [-45,39,5], ...dropHand(.702), attach: 0, off: [-.231,.833,.268], offFree: .56, curlL: .1, elbowL: 1 }],
  [12.62, { hips: [-0.025,-0.181,-0.102], hipsR: [-14,10,4], torso: [-17,23,3], head: [-39,46,9], ...dropHand(.709), off: [.031,.641,.324], offFree: 1, curlR: .95, shrugR: 10, kneeR: -13 }],
];

const relinquish: Keys = [
  [13.04, { hips: [-0.03,-0.191,-0.118], torso: [-17,25,4], head: [-37,49,11], ...dropHand(.701), off: [.077,.508,.235], shrugL: -10, curlL: .25 }],
  [13.4, { hips: [-0.032,-0.192,-0.112], torso: [-16,26,4], head: [-37,48,10], ...dropHand(.7), elbowR: -8, curlR: .92 }],
  [14.33, { hips: [-0.042,-0.13,-0.067], hipsR: [-14,7,4], torso: [-5,18,6], head: [47,4,3], off: [.17,.553,.197], ...dropHand(.727), shrugR: 5, kneeR: -8 }],
  [14.7, { head: [52,3,3], torso: [-7,16,8], hips: [-0.043,-0.138,-0.072] }],
  [15.85, { head: [-69,4,3], torso: [-18,16,6], hips: [-0.057,-0.138,-0.043], ...dropHand(.725), off: [.183,.559,.143] }],
  [16.42, { head: [-76,6,5], torso: [-19,18,6] }],
  [16.84, { head: [-59,19,6], torso: [-18,22,6], hips: [-0.049,-0.15,-0.05], shrugR: 7 }],
  [17.5, { hips: [-0.061,-0.169,-0.051], hipsR: [-15,10,4], torso: [-16,24,6], head: [-38,37,8], ...dropHand(.738), curlR: .94, off: [.15,.549,.158], elbowR: -2 }],
  [18.25, { hips: [-0.062,-0.16,-0.05], ...dropHand(.732), curlR: .78, shrugR: 4 }],
  [18.85, { ...dropHand(.741), curlR: .43, elbowR: -4 }],
  [19.52, { hips: [-0.049,-0.132,-0.043], torso: [-18,22,6], head: [-35,32,6], ...dropHand(.75,.01), curlR: 0.22, shrugR: 2, off: [.208,.56,.155] }],
  [19.92, { ...dropHand(.76,.04,-.026), curlR: 0.16, elbowR: 1 }],
  // Ten centimetres short. The other man takes the weight.
  [20.76, { hips: [-0.048,-0.15,-0.035], hipsR: [-15,9,4], torso: [-20,24,6], head: [-42,36,5], ...dropHand(.764,.048,-.033), shrugR: 3, elbowR: 6 }],
  [21.24, { ...dropHand(.762,.057,-.037), curlR: 0.25, shrugR: 2, elbowR: 6, hips: [-0.028,-0.126,-0.023], torso: [-13,20,3] }],
  [21.85, { tip: [.1,.55,-.8], hips: [0.102,-0.103,-0.006], torso: [-6,12,1], head: [-31,32,5], ...dropHand(.71,.104,-.049), off: [0.34,0.57,0.19], curlR: 0.536, elbowR: 0, hipsR: [-3,6,1], kneeR: -3 }],
  [22.68, { tip: [.1,.55,-.8], hips: [0.021,-0.093,-0.054], hipsR: [-5,7,0], torso: [-1,17,1], head: [-9,25,2], ...dropHand(.681,.107,-.031), curlR: 0.55, off: [.248,.63,.148], shrugR: -6, offFree: 1 }],
  [23.2, { hips: [-0.035,-0.121,-0.09], hipsR: [-6,9,0], torso: [6,18,0], head: [18,26,0], off: [.284,.636,.16], curlR: 0.44, shrugL: -8, offFree: 1, elbowR: -15, main: [-0.234,0.73,0.182] }],
];

// He takes the sword by the cross first. He can only lift it after the
// trailing foot is under him and the other hand has closed on the pommel.
const draw: Keys = [
  [23.72, { hips: [0.031,-0.14,-0.054], hipsR: [10,10,-1], torso: [22,20,-4], head: [23,34,-3], main: [-0.129,0.82,0.347], tip: [-0.75,0.5,0.27], edge: [-0.13,-0.18,1], elbowR: -8, off: [.288,.851,.356], offFree: .57, curlL: .18, curlR: .12, kneeR: 0 }],
  [24.22, { hips: [.064,-.19,.025], hipsR: [14,16,-3], torso: [34,31,-6], head: [12,38,-4], main: [.097,.912,.461], tip: [-.1,-1,.16], edge: [-1,.1,0], off: [.283,1.039,.48], offTip: [-.1,-1,.16], offEdge: [-1,.1,0], elbowR: 23, elbowL: 15, offFree: 0, curlR: .14, shrugR: 3 }],
  [24.48, { ...sword, hips: [0.062,-0.194,0.019], torso: [32,28,-6], head: [8,34,-4], off: [.223,1.133,.482], curlR: .72, curlL: .4 }],
  [24.79, { ...sword, hips: [0.061,-0.193,0.041], hipsR: [14,19,-3], torso: [34,32,-5], head: [9,38,-4], off: [.223,1.133,.482], curlR: .98, curlL: .96, attach: 1, offSlide: 0, shrugR: 5, shrugL: 4 }],
  [25.02, { ...sword, hips: [0.054,-0.165,0.018], torso: [31,28,-3], head: [9,35,-4], shrugR: -4, shrugL: -2 }],
  [25.36, { hips: [0.056,-0.096,0.021], hipsR: [7,4,-1], torso: [16,8,-2], head: [9,17,-2], main: [.144,1.24,.525], tip: [-.13,-1,.21], edge: [-1,.15,0], elbowR: 17, elbowL: 6, shrugR: 2, shrugL: 4 }],
  [25.61, { hips: [0.067,-0.074,0.014], hipsR: [1,4,0], torso: [6,7,-4], head: [3,9,-1], main: [-.023,1.296,.521], tip: [-.49,-.67,.63], edge: [-.82,.56,-.02], attach: 1, elbowR: -5, off: [0.039,1.396,0.416], curlL: .94, offTip: [-0.46,-0.68,0.51], offEdge: [-1,0.03,0], offFree: 0, elbowL: -8 }],
  [25.98, { hips: [0.081,-0.103,0.054], hipsR: [-11,8,1], torso: [-10,21,-7], head: [-11,11,0], main: [-0.215,1.007,0.564], tip: [-.854,-.477,.19], edge: [-.53,.82,-.25], attach: 0, off: [0.029,1.1,0.411], offFree: 0, curlL: .14, elbowR: -13, elbowL: -17, shrugL: -2, offTip: [-0.3,0,1], offEdge: [-0.33,0.84,-0.17] }],
  [26.38, { hips: [0.107,-0.164,0.058], hipsR: [-21,16,-4], torso: [-23,36,-17], head: [-9,14,1], main: [-0.419,0.696,0.448], tip: [-.9,-.401,-.075], edge: [-.24,-.59,.8], off: [0.205,0.839,0.444], offFree: 1, curlL: .33, shrugR: -3, shrugL: -10, elbowR: 12, offTip: [-0.2,0.1,1], offEdge: [0,-1,0.1], elbowL: -6 }],
  [26.65, { hips: [0.108,-0.148,0.055], torso: [-27,36,-16], head: [-5,11,1], main: [-0.405,-0.466,0.3], mainRoot: .08, tip: [-.9,-.413,-.16], edge: [-.3,-.75,.4], off: [0.29,-0.56,0.25], offRoot: 0, elbowR: 20, shrugR: -1, look: .3, breath: .5, offFree: 1, offTip: [-0.11,0.11,0.94] }],
  [27, { ...guard, tip: [-.92,-.414,-.142], edge: [-.26,-.76,.43], mainRoot: 0, offRoot: 0, look: .6, breath: 1, shrugR: 0, elbowL: 0, slide: 0, offSlide: 0, hips: [0.104,-0.15,0.041], torso: [-28,37,-16], offFree: 1, main: [-0.449,-0.535,0.29], elbowR: 19 }],
];

export const forsake: ClipDef = {
  stance: 'p1', lead: { hips: 0, torso: 0, head: 0 }, fade: .5,
  keys: [...spent,...rope,...catches,...relinquish,...draw],
  thumbLift: t => 23*smooth(17.5,18.21,t)*(1-smooth(18.48,19.45,t)),
  hold: [[1.65,'standard',upright],...track(first,second,last),[24.64,'bossSword','R']],
  follow(t,p) {
    // Follow the man folding onto the loaded arm. The prop owns the
    // sliding hand, the recording owns the bend through the back.
    const bend = smooth(8.95,10.64,t)*(1-smooth(11.32,13.22,t));
    if (bend) curve(p,lower,bend,.4*bend);
    const pull = smooth(23.45,24.61,t)*(1-smooth(25.48,26.05,t));
    if (pull) curve(p,rise,smooth(24.12,25.71,t),.64*pull);
    const wait = smooth(13.55,14.86,t)*(1-smooth(18.96,20.18,t));
    if (wait) curve(p,fold,smooth(13.04,19.89,t)*.56,.47*wait);
    // The open left hand hangs outside the edge of the tasset.
    const hem = smooth(12.32,12.92,t)*(1-smooth(22.84,23.97,t));
    const past = smooth(20.28,21.9,t)*(1-smooth(23.23,24.08,t));
    p[C.off] += .135*hem + .052*past;
    p[C.off+2] += .129*smooth(12.32,12.85,t)*(1-smooth(13.04,14.14,t));
    p[C.off+2] += .086*hem;
    p[C.elbowL] += .035*hem + .17*past;
    if (t<9) follow(first,t,p);
    else if (t<13) follow(second,t,p);
    else {
      follow(last,t,p,1-smooth(21.25,22.84,t));
      // Sweep the cuff forward around the tasset as he steps back.
      // Keep this local to the departure so the shared catch stays exact.
      const clear = smooth(22,22.68,t)*(1-smooth(22.78,23.72,t));
      p[C.main] += .008*clear - .022*smooth(22.23,22.41,t)*(1-smooth(22.41,22.65,t));
      p[C.main+1] += .055*clear;
      p[C.main+2] += .272*clear;
      p[C.elbowR] -= .184*clear;
    }
  },
  feet: {
    L: [[.69,1.19,.142,.065,10,.052],[7.3,7.8,.11,-.099,18,.053],[9.58,9.986,.077,-.305,6,.072],[12.065,12.479,.114,-.015,17,.063],[23.03,23.46,.15,.25,8,.075]],
    R: [[6.42,6.82,-.158,.157,-13,.071],[21.87,22.33,-.17,-.2,-44,.074]],
    heelL: [[9.94,0],[10.46,59],[10.83,62],[11.42,34],[11.95,0]],
  },
};

// On a return visit he knows the weight. He tears the rope in one pull,
// lifts the thumb and waits for the man beside him before turning away.
const brief = drop(3.1,4,12,.132,5.2);
const shortTime = (t: number) => 8-(27-t)*.827;
export const forsakeShort: ClipDef = {
  stance: 'p1', fade: .5, lead: { hips: 0, torso: 0, head: 0 },
  hold: [[1.05,'standard',upright],...track(brief),[shortTime(24.64),'bossSword','R']],
  follow(t,p) {
    const hem = smooth(2.51,2.99,t)*(1-smooth(4.81,5.53,t));
    const past = smooth(4.01,4.67,t)*(1-smooth(4.89,5.53,t));
    p[C.off] += .133*hem + .06*past;
    p[C.off+2] += .113*smooth(2.34,2.86,t)*(1-smooth(2.97,3.24,t));
    p[C.off+2] += .095*hem;
    p[C.elbowL] += .035*hem + .17*past;
    const pull = smooth(5.06,5.94,t)*(1-smooth(6.78,7.21,t));
    if (pull) curve(p,rise,smooth(5.62,6.93,t),.64*pull);
    follow(brief,t,p,1-smooth(4.12,4.76,t));
    const clear = smooth(4.32,4.62,t)*(1-smooth(4.67,5.18,t));
    p[C.main] += .012*clear;
    p[C.main+1] += .029*clear;
    p[C.main+2] += .177*clear;
    p[C.elbowR] -= .136*clear;
  },
  thumbLift: t => 23*smooth(2.57,2.81,t)*(1-smooth(2.84,3.15,t)),
  keys: [
    ...spent.map(([t,k]): [number,Key] => [t*(1.05/1.65),k]),
    [1.69, { hips: [-.024,-.153,-.053], hipsR: [-16,10,2], torso: [-18,23,5], head: [-37,36,4], ...dropHand(.789), curlR: .62, off: [.089,-.359,.284], offTip: [-.32,.52,.61], offEdge: [-.58,-.3,-.33], offFree: .43, curlL: .23 }],
    [2.04, { hips: [.015,-.177,-.067], hipsR: [-17,11,2], torso: [-41,17,1], head: [-52,37,2], ...dropHand(.795), offRoot: 1, off: [-.304,.857,.135], offTip: [-.4,1,.15], offEdge: [-.6,-.2,-1], curlL: .68, offFree: .09, kneeR: -17 }],
    [2.33, { hips: [.023,-.149,-.073], hipsR: [-15,8,1], torso: [-38,17,1], ...dropHand(.815,.015,-.008), curlR: .39, elbowR: 4, shrugR: 1, off: [-.306,.889,.13], curlL: .91 }],
    [2.61, { hips: [.027,-.108,-.078], torso: [-20,14,-2], head: [-42,25,-1], ...dropHand(.86,.043,-.032), curlR: .48, off: [-.139,.942,.234], curlL: .65, offFree: .3, shrugR: -3 }],
    [2.95, { hips: [-.017,-.111,-.048], hipsR: [-11,8,1], torso: [-12,16,3], head: [-37,28,2], ...dropHand(.761,.011,-.002), curlR: .16, elbowR: -4, off: [.109,.71,.251], offTip: [-.23,.1,1], offEdge: [0,-1,.1], offFree: .83, curlL: .2, kneeR: -6 }],
    [3.22, { hips: [-.038,-.123,-.041], torso: [-16,21,4], head: [-35,34,3], ...dropHand(.755,.028,-.02), curlR: 0.16, off: [.218,.599,.181], offFree: 1, shrugR: 1 }],
    [3.96, { hips: [-.046,-.15,-.032], hipsR: [-15,9,4], torso: [-19,24,6], head: [-42,36,5], ...dropHand(.764,.048,-.033), curlR: 0.23, shrugR: 3, elbowR: 6, off: [.241,.574,.15] }],
    [4.27, { hips: [-.028,-.13,-.054], torso: [-12,20,3], head: [-31,32,5], ...dropHand(.735,.067,-.04), curlR: 0.32, off: [.262,.603,.162], elbowR: -2 }],
    [4.72, { ...relinquish[relinquish.length-1][1], kneeR: -3 }],
    ...draw.map(([t,k]): [number,Key] => [shortTime(t),k]),
  ],
  feet: { L: [[.36,.77,.142,.065,10,.05],[4.64,5.045,.15,.25,8,.075]] },
};
