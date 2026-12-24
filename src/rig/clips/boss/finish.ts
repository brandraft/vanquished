// The follow-through is a promise. When he has another blow left, the rear
// foot takes the weight and the pole rises. Otherwise the edge takes it.
import { followTime, type Move } from '../../../core/moves.ts';
import { C, applyKey, mix, newPose, type Key, type Pose } from '../../pose.ts';
import { DEG, qaxis, qmul, qrot, quat, smooth, vec } from '../../math.ts';
import { at, cut } from './util.ts';

const loaded = (k: Key) => applyKey(newPose(), {
  head: [0, 2, 0], look: 0.82, shrugR: 8, shrugL: 4,
  curlL: 0.95, curlR: 0.99, ...k,
});
const spent = (k: Key) => applyKey(newPose(), {
  head: [0, 58, 4], look: 0.08, shrugR: -6, shrugL: -4,
  off: [0.28, -0.52, 0.17], offFree: 0.67, curlL: 0.24, ...k,
});
const draw = loaded({
  hips: [0.045, -0.24, 0.09], hipsR: [51, 12, -6], torso: [101, 29, -14], head: [20, 12, 0],
  main: at(106, 0.18, -0.16, 0.43), ...cut(97, 26), attach: 1, offSlide: 0.105, elbowL: 55,
});
// For the short reverse jab, bring the spike round over the back hip.
const reverse = loaded({
  hips: [0.055, -0.24, 0.055], hipsR: [38, 13, -4], torso: [98, 26, -10], head: [11, 5, 0],
  main: [0.42, 0.04, -0.34], ...cut(92, 36, 1, -46), attach: 1, offSlide: 0.11, elbowL: 55,
});
const betweenTurns = loaded({
  hips: [0, -0.23, 0.06], hipsR: [18, 10, 2], torso: [42, 25, -7], head: [-20, 6, 0],
  main: at(42, -0.01, -0.11, 0.46), ...cut(92, 28), attach: 1, offSlide: 0.1, elbowR: 83,
});
const spun = spent({
  hips: [0.01, -0.285, 0.05], hipsR: [12, 20, 0], torso: [26, 43, -6], head: [3, 57, 2],
  main: [0.064, -0.38, 0.435], ...cut(76, -22), attach: 1, offSlide: 0.12, elbowR: 83, offFree: 0, curlL: 0.87,
});
const wind = loaded({
  hips: [-0.06, -0.24, 0.08], hipsR: [-52, 14, 6], torso: [-88, 27, 12], head: [-18, 3, 0],
  main: [-0.51, -0.045, 0.205], ...cut(-89, 25), attach: 1, offSlide: 0.05,
});
const retract = loaded({
  hips: [0.07, -0.25, 0.02], hipsR: [40, 12, -4], torso: [68, 26, -8], head: [8, 2, 0],
  main: [-0.28, 0.04, 0.23], ...cut(34, 18, 1, 32), attach: 1, offSlide: 0.16, elbowR: -64,
});
const traverse = loaded({
  hips: [0.07, -0.25, 0.02], hipsR: [40, 12, -4], torso: [68, 26, -8], head: [8, 2, 0],
  main: [-0.27, 0.09, 0.03], ...cut(49, 25, 1, 43), attach: 1, offSlide: 0.11, elbowR: -73,
});
const check = loaded({
  hips: [-0.055, -0.22, 0.03], hipsR: [-25, 13, 4], torso: [-40, 26, 9],
  main: [-0.45, 0.03, 0.33], ...cut(-105, 29), attach: 1, offSlide: 0.05,
});
const steelL = loaded({
  hips: [0.055, -0.24, 0.08], hipsR: [44, 14, -6], torso: [88, 29, -13], head: [23, 4, 0],
  main: at(88, 0.10, 0.045, 0.50), ...cut(113, 32), off: at(88, 0.34, -0.16, 0.20), elbowR: 34,
});
const steelR = loaded({
  hips: [-0.055, -0.24, 0.07], hipsR: [-48, 15, 6], torso: [-81, 29, 12], head: [-17, 4, 0],
  main: [-0.50, 0.04, 0.13], ...cut(-91, 35, -1), off: at(-81, 0.32, -0.11, 0.28), elbowR: 38,
});
const lift = loaded({
  hips: [-0.03, -0.26, 0.05], hipsR: [-24, 16, 2], torso: [-36, 29, 5],
  main: [-0.34, 0.045, 0.37], ...cut(-59, 34), off: [0.3, -0.28, 0.35], attach: 1, offFree: 0, elbowL: 22,
});
const poleL = spent({
  hips: [0.10, -0.437, 0.15], hipsR: [38, 34, -7], torso: [86, 74, -16], head: [28, 85, -7],
  main: [0.408, -0.398, -0.33], ...cut(86, -12.28), off: [0.436, -0.46, -0.14], offSlide: 0.09, offFree: 1, curlL: 0.09, elbowL: 48,
});
const poleR = spent({
  hips: [-0.09, -0.42, 0.12], hipsR: [-28, 31, 5], torso: [-42, 72, 19], head: [-22, 84, 4],
  main: [-0.26, -0.33, 0.50], ...cut(-71, -15.45), off: [0.57, -0.20, 0.13], offSlide: 0.12, offFree: 1, curlL: 0.09,
});
const point = spent({
  hips: [0.01, -0.39, 0.18], hipsR: [24, 21, -2], torso: [40, 51, -5],
  main: [-0.295, -0.33, 0.48], ...cut(9, -19.4), attach: 1, offSlide: 0.12, offFree: 0, curlL: 0.86, elbowR: -66,
});
const butt = spent({
  hips: [0.03, -0.35, 0.09], hipsR: [-32, 18, 4], torso: [-42, 56, 9],
  main: [-0.49, -0.18, 0.12], ...cut(-116, -26.5), off: [0.38, -0.51, 0.21], offSlide: 0.18, offFree: 1, curlL: 0.09,
});
const slump = spent({
  hips: [-0.02, -0.4, 0.10], hipsR: [-12, 26, 7], torso: [-20, 66, 15], head: [-18, 74, 8],
  main: [-0.56, 0.74, 0.52], mainRoot: 1, ...cut(-116, -24.5), off: [0.12, -0.51, 0.20],
});
const dragL = spent({
  hips: [0.08, -0.38, 0.125], hipsR: [28, 24, -6], torso: [52, 61, -15], head: [16, 72, -10],
  main: at(52, 0.04, -0.39, 0.44), ...cut(79, -24.5), off: at(52, 0.34, -0.51, -0.08),
});
const dragR = spent({
  hips: [-0.11, -0.38, 0.14], hipsR: [-32, 23, 6], torso: [-54, 62, 18], head: [-24, 78, 9],
  main: [-0.53, -0.275, 0.22], ...cut(-75, -31, -1, -16), elbowR: -48, off: at(-53, 0.37, -0.51, -0.1),
});
const dip = spent({
  hips: [0.02, -0.37, 0.14], hipsR: [12, 22, -3], torso: [22, 50, -4],
  main: [-0.18, -0.38, 0.53], ...cut(-18, -28), off: [0.32, -0.44, 0.06],
});

// Keep the leg tracks, turns and somersaults from the original clips.
// The cleaves, slam, leap and quake already end with a grounded weapon.
// Lead is how far before the last active sample the hands start to
// change course. The rising cut must turn before it locks out overhead.
const endings: Record<string, [lead: number, rest: Pose, wind?: Pose]> = {
  'p1.sweepR': [0.085, poleL, draw], 'p1.sweepL': [0.085, poleR, wind], 'p1.butt': [0.085, butt, check],
  'p1.stomp': [0, slump], 'p1.spin': [0, spun], 'p1.thrust': [0.12, point, retract], 'p1.thrust2': [0.12, point],
  'p2.slashR': [0.05, dragL, steelL], 'p2.slashL': [0.05, dragR, steelR], 'p2.backhand': [0.05, dragR, steelR],
  'p2.rush': [0.12, dragL, steelL], 'p2.flip': [0.12, dip, lift], 'p2.pierce': [0.12, dip, lift],
};

// Roll the edge down without steering the live swing sideways. Rotate
// about the horizontal perpendicular to the pole, keeping its twist.
const level: Record<string, number> = {
  'p1.sweepR': -23, 'p1.sweepL': -25.1, 'p1.spin': -17,
  'p2.slashL': -19,
};
const grip = quat(), tilt = quat(), up = vec(0, 1, 0), axis = vec();
function lowerEdge(p: Pose, angle: number, weight: number) {
  for (let i = 0; i < 4; i++) grip[i] = p[C.mainQ + i];
  qrot(axis, grip, up);
  const x = axis[0], z = axis[2], span = Math.sqrt(x * x + z * z);
  if (span < 0.01) return;
  const pitch = Math.atan2(axis[1], span);
  axis[0] = z / span; axis[1] = 0; axis[2] = -x / span;
  qaxis(tilt, axis, Math.max(0, pitch - angle * DEG) * weight);
  qmul(grip, tilt, grip);
  p.set(grip, C.mainQ);
}

function catchWeight(p: Pose, name: string, t: number, start: number, end: number, returning: string) {
  // Knees and shoulder give first. On an ending the grip goes with
  // them. On a link he catches the weight in his wrists.
  const sweep = name === 'p1.sweepL' || name === 'p1.sweepR';
  const fold = !returning && (name === 'p1.sweepL' || name === 'p1.thrust' || name === 'p1.thrust2' || name === 'p1.butt');
  const effort = fold ? smooth(start, start + 0.155, t) * (1 - smooth(end + 0.11, end + 0.175, t))
    : smooth(start, end + 0.045, t) * (1 - smooth(end, end + 0.15, t));
  const drop = (returning ? 0.034 : fold && sweep ? 0.165 : 0.103) * effort;
  p[C.hips + 1] -= drop;
  p[C.main + 1] += drop * (1 - p[C.mainRoot]) * (returning ? 1.65 : fold ? 0.86 : 0.22);
  p[C.head + 1] += (returning ? 0 : 0.38) * effort;
  p[C.shrugR] += (returning ? 0.11 : -0.1) * effort;
  if (returning && returning !== 'butt' && sweep) {
    // The elbow leads the catch, so he is already guarding his ribs
    // when the flag goes end-on behind the shoulder.
    const catchUp = smooth(start + 0.025, start + 0.15, t);
    p[C.main + 1] += 0.135 * catchUp;
    p[C.shrugR] += 0.19 * catchUp;
    p[C.torso + 2] += (name === 'p1.sweepR' ? -0.18 : 0.18) * catchUp;
  } else if (!returning && name === 'p1.sweepR') {
    const sink = smooth(start, start + 0.165, t) * (1 - smooth(end, end + 0.15, t));
    p[C.hips + 1] -= 0.108 * sink;
    p[C.main + 1] += 0.108 * sink;
    p[C.head + 1] += 0.52 * sink;
    p[C.look] *= 1 - 0.86 * sink;
  } else if (fold) {
    p[C.torso + 1] += (sweep ? 0.34 : 0.47) * effort;
    p[C.head + 1] += 0.52 * effort;
    p[C.look] *= 1 - 0.86 * effort;
    p[C.shrugR] -= 0.11 * effort;
  }
  if (!returning && t < end + 0.175 && level[name]) lowerEdge(p, level[name], smooth(start + 0.025, end - 0.01, t) * (1 - smooth(end + 0.12, end + 0.175, t)));
  if (!returning && (sweep || name === 'p1.thrust')) {
    const elbow = smooth(start, end, t) * (1 - smooth(end + 0.03, end + 0.18, t));
    if (name === 'p1.sweepL') {
      p[C.elbowL] += 52 * DEG * elbow;
      p[C.offSlide] += 0.06 * elbow;
    } else if (name === 'p1.sweepR') p[C.elbowL] += 20 * DEG * elbow;
    else if (name === 'p1.thrust') p[C.elbowL] += 10 * DEG * elbow;
  }
}

function followThrough(p: Pose, name: string, m: Move, t: number, returning: string) {
  const hits = m.hits!;
  if (name === 'p1.spin' && t < hits[1].t0) {
    // Lift during the blind half-turn. Back at cutting height before the second hit.
    const rise = smooth(hits[0].t1, hits[0].t1 + 0.18, t) * (1 - smooth(hits[1].t0 - 0.105, hits[1].t0 - 0.01, t));
    if (rise > 0) mix(p, p, betweenTurns, rise, C.hips, C.kneeR);
    return;
  }
  const ending = endings[name];
  if (!ending) return;
  const hitEnd = hits[hits.length - 1].t1, end = Math.ceil(hitEnd * 60) / 60, start = followTime(m);
  if (t <= start) return;
  let target = returning && ending[2] ? ending[2] : ending[1];
  if (returning === 'butt') target = reverse;
  if (name === 'p1.thrust' && returning === 'sweepL') target = traverse;
  const short = name === 'p1.sweepR' || name === 'p2.backhand';
  const release = returning ? 1 : 1 - smooth(hitEnd + (short ? 0.36 : 0.42), Math.min(hitEnd + (short ? 0.60 : 0.88), m.dur - 0.07), t);
  if (release <= 0) return;
  catchWeight(p, name, t, start, end, returning);
  const elapsed = t - end + ending[0];
  if (elapsed <= 0) return;
  const settle = name === 'p2.rush' ? 0.22 : returning || name === 'p1.stomp' ? 0.19 : 0.15;
  const body = smooth(0, settle, elapsed) * release;
  const hands = smooth(0, settle + 0.025, elapsed) * release;
  if (name === 'p1.sweepR') p[C.footR + 4] *= 1 - smooth(0, 0.215, elapsed);
  mix(p, p, target, body, C.hips, C.head);
  mix(p, p, target, smooth(0.024, settle + 0.025, elapsed) * release, C.head, C.main);
  // The supporting hand lets go only as the tip starts to bear weight.
  const letsGo = target === poleL || target === poleR || target === butt;
  const attached = p[C.attach], relaxed = p[C.offFree];
  mix(p, p, target, hands, C.main, C.kneeR);
  if (name === 'p1.sweepL') p[C.main + 1] += 0.020 * smooth(end - 0.12, end + 0.02, t) * (1 - smooth(end + 0.085, end + 0.175, t));
  if (letsGo) {
    if (target === poleL) for (let i = C.off; i < C.offQ; i++) p[i] = target[i];
    const hand = smooth(end - 0.025, end + 0.11, t) * release;
    p[C.attach] = attached * (1 - hand);
    p[C.offFree] = relaxed + (1 - relaxed) * hand;
  }
  mix(p, p, target, body, C.shrugR, C.turn);
  p[C.offSlide] += (target[C.offSlide] - p[C.offSlide]) * hands;

  if (returning && m.cancel?.attack !== undefined) {
    // Keep winding over the rear leg until the next step takes over.
    const turn = smooth(end + 0.045, m.cancel.attack + 0.06, t);
    const side = target[C.torso] > 0 ? 1 : -1;
    p[C.hips] += side * 0.04 * turn;
    p[C.hips + 1] -= 0.032 * turn;
    p[C.hipsR] += side * 0.1 * turn;
    p[C.torso] += side * 0.15 * turn;
    p[C.main + 1] += 0.06 * turn;
  }
}

// A straight crossfade puts the shaft through the chest on three reversals.
// Offset the arc at mid-blend in shoulder space, sliding the off hand with it.
const jabArc = [0.16, -0.38, 0.07, 0.09];
const crossArc = [-0.31, 0.16, -0.17, -0.08];
const rushArc = [-0.09, 0.10, 0.52, 0];
export function returnArc(from: string | undefined, next: string) {
  if (from === 'p1.sweepR' && next === 'p1.butt') return jabArc;
  if (from === 'p1.thrust' && next === 'p1.sweepL') return crossArc;
  if (from === 'p2.rush' && next === 'p2.slashR') return rushArc;
  return null;
}

// Lead the low cuts with a turn of the wrists. The yard runs along local X.
// Feather it flat before the lower spur reaches the water and keep it flat
// until the tip comes up. The axis of the weapon and its hit path don't turn.
const feather: Record<string, [start: number, flat: number, lift: number, clear: number]> = {
  'p1.sweepR': [0.80, 1.07, 1.71, 1.98],
  'p1.sweepL': [0.30, 0.60, 1.45, 1.73],
  'p1.thrust': [0.88, 1.16, 1.71, 1.97],
  'p1.thrust2': [0.58, 0.86, 1.41, 1.67],
  'p1.butt': [0.55, 0.76, 1.17, 1.38],
  'p1.stomp': [0.87, 1.09, 1.36, 1.60],
  'p1.spin': [1.72, 2.03, 2.67, 2.92],
};
export function finishSwing(p: Pose, name: string, m: Move, t: number, returning: string) {
  followThrough(p, name, m, t, returning);
  const f = feather[name];
  if (!f || t <= f[0] || t >= f[3]) return;
  const lift = returning ? m.hits![0].t1 - 0.05 : f[2];
  const clear = returning ? lift + 0.24 : f[3];
  if (t >= clear) return;
  const weight = smooth(f[0], f[1], t) * (1 - smooth(lift, clear, t));
  const i = C.mainQ, x = p[i], y = p[i + 1], z = p[i + 2], w = p[i + 3];
  const yardY = 2 * (x * y + z * w), edgeY = 2 * (y * z - x * w);
  const roll = -Math.atan2(yardY, -edgeY);
  qaxis(tilt, up, roll * weight);
  grip[0] = x; grip[1] = y; grip[2] = z; grip[3] = w;
  qmul(grip, grip, tilt);
  p.set(grip, i);
}
