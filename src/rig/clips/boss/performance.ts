// Playback under constraints. Zero on the stride clock is left heel strike.
// Keep the two planted feet, the simulation heading and the weapon independent
// of the recorder's path, including when steering cuts a step short.
import { C, type Pose } from '../../pose.ts';
import { lerp, smooth } from '../../math.ts';
import { guard, heavy, rest, wait, wounded, lower, rise, recover } from './samples.ts';

const width = 26;
export function read(a: Int16Array, t: number, k: number) {
  const end = a.length / width - 1, f = Math.max(0,Math.min(end,t*end));
  const i = Math.min(end-1,Math.floor(f)), j = i*width+k;
  return (a[j]+(a[j+width]-a[j])*(f-i))/8192;
}
const cycle = (x: number) => x-Math.floor(x);
const gait = new Float64Array(width);

export function march(p: Pose, rhythm: number, duty: number, amount: number,
                      run: number, heading: number, retreat: number, home: number) {
  const side = Math.abs(Math.sin(heading)), turn = 1-.43*side;
  // Mid-stance shifts when he hurries. At speed shorten the lateral
  // excursion and leave the flight and compression to the runner.
  const t = cycle(rhythm + (.60-duty)*.5);
  const hurt = .36*home, change = .22+.47*run+.28*side;
  for (let j=0; j<width; j++) {
    const walk = lerp(read(heavy,t,j),read(guard,t,j),change);
    gait[j] = lerp(walk,read(wounded,t,j),hurt);
  }
  const g = gait, a = amount, h = a*turn, beat = Math.cos(4*Math.PI*(rhythm-.5*duty));
  p[C.hips] = lerp(p[C.hips],g[0]*(.89-.58*run),a);
  p[C.hips+1] = lerp(p[C.hips+1],lerp(-.032+g[1]+.004*beat,-.085-.049*beat,run),a);
  p[C.hips+2] = lerp(p[C.hips+2],.012+.024*run+g[2]*.54*(1-2*retreat),a);
  p[C.hipsR] = lerp(p[C.hipsR],heading*.55+g[3]*(1-1.65*retreat),h);
  p[C.hipsR+1] = lerp(p[C.hipsR+1],.072+.096*run+g[4],h);
  p[C.hipsR+2] = lerp(p[C.hipsR+2],g[5]*.85,h);
  p[C.torso] = lerp(p[C.torso],heading*.26-.09+g[6]*(.73-.96*retreat),h);
  p[C.torso+1] = lerp(p[C.torso+1],.146+.132*run+g[7]-.013*beat,h);
  p[C.torso+2] = lerp(p[C.torso+2],.013+g[8]*.79,h);
  p[C.head] += h*g[9]*.54;
  p[C.head+1] += h*g[10]*.78;
  p[C.head+2] += h*g[11]*.68;
  for (let j=15; j<width; j++) p[C.waist+j-15] += h*g[j]*(j===24?.31:.76);
  p[C.shrugR] = lerp(p[C.shrugR],-.024+.22*g[6],h);
  p[C.shrugL] = lerp(p[C.shrugL],-.08+.85*g[13],h);
  const free = h*(1-.71*side)*(1-.65*run);
  p[C.off] = lerp(p[C.off],.385+.63*g[12],free);
  p[C.off+1] = lerp(p[C.off+1],-.595+g[13]*.8+.05*run,free);
  p[C.off+2] = lerp(p[C.off+2],.135+g[14]*(.84-1.45*retreat),free);
  p[C.elbowL] += h*g[13]*1.22;
  p[C.curlL] = lerp(p[C.curlL],.25+.4*g[13],h);
}

// Inside striking distance the elbow has to stay tucked away from
// the weapon. Carry the rotation from his guarded walk through the
// free shoulder and nape even when the full backswing has stopped.
export function shelter(p: Pose, rhythm: number, duty: number, amount: number) {
  const t = cycle(rhythm+(.6-duty)*.5);
  p[C.shrugL] += amount*read(guard,t,13)*.82;
  p[C.protL] += amount*read(guard,t,25)*.75;
  p[C.elbowL] += amount*read(guard,t,14)*1.17;
  p[C.curlL] += amount*read(guard,t,14)*.64;
  p[C.nape] += amount*read(guard,t,21);
  p[C.nape+1] += amount*read(guard,t,22);
  p[C.nape+2] += amount*read(guard,t,23);
}

// The old man's ribs rise unevenly. The neck leads a glance, the arm
// trails it. A separate slow weight shift stops the two repeating in sync.
export function breathing(p: Pose, time: number, amount: number) {
  const t = cycle(time/5.36), f = cycle(time/4.52);
  for(let j=0;j<12;j++) {
    const gain = j===1 ? .28 : j===2 ? .26 : j===7 ? .22 : j===9 ? .16 : j===10 ? .34 : .62;
    p[j] += amount*(gain*read(wait,t,j)+read(rest,f,j));
  }
  curve(p,rest,f,amount*.74);
  const hand = .014*smooth(.2,.7,t)*(1-smooth(.72,1,t));
  p[C.off] += amount*(read(rest,f,12)+.036);
  p[C.off+1] += amount*read(rest,f,13);
  p[C.off+2] += amount*read(rest,f,14);
  p[C.shrugL] += amount*(read(rest,f,13)-hand*3);
  p[C.elbowL] += amount*read(wait,t,14)*2;
  p[C.curlL] -= amount*hand*7;
}

// Keep the crutch, both boots and the blade socket on their solved paths.
// During the fall it is the ribs that turn first, then the head, then
// the arm swings through. On rising he has to bring the chest over the
// front knee again. The actor in the recording leads with the other leg.
export function broken(t: number, p: Pose) {
  const sink = smooth(.26,.71,t)*(1-smooth(.82,1.18,t));
  const up = smooth(2.84,3.23,t)*(1-smooth(3.58,3.91,t));
  const hold = smooth(.91,1.4,t)*(1-smooth(2.65,3.16,t));
  const reach = smooth(.29,.53,t)*(1-smooth(.65,1.04,t));
  const r = (t-.24)/.83;
  p[C.off] += reach*(read(recover,r,12)-.44)*.32;
  p[C.off+1] += reach*(read(recover,r,13)+.18)*.16;
  p[C.off+2] += reach*read(recover,r,14)*.24;
  p[C.shrugL] += reach*.27*read(recover,r,13);
  p[C.elbowL] += reach*.28*read(recover,r,8);
  p[C.curlL] *= 1-.42*reach;
  p[C.head+1] += reach*(read(recover,r,10)-.72)*.52;
  pitch(p,lower,(t-.19)/.72,sink*.34);
  pitch(p,rise,(t-2.87)/.95,up*.58);
  breathing(p,t,hold*.42);
}

export function curve(p: Pose, a: Int16Array, t: number, amount: number) {
  for(let j=15;j<width;j++) p[C.waist+j-15] += amount*read(a,t,j);
}

export function pitch(p: Pose, a: Int16Array, t: number, amount: number) {
  if (!amount) return;
  p[C.hipsR+1] = lerp(p[C.hipsR+1],read(a,t,4),amount);
  p[C.torso+1] = lerp(p[C.torso+1],read(a,t,7),amount);
  p[C.head+1] = lerp(p[C.head+1],read(a,t,10),amount*.66);
  curve(p,a,t,amount*.59);
  p[C.shrugR] -= amount*.07;
}

export function stricken(t: number, p: Pose) {
  // The trailing boot bears his weight first. Roll the front heel
  // up more slowly while the other toe is still coming down.
  p[C.footL+2] -= .046*smooth(.18,.28,t)*(1-smooth(.31,.46,t));
  const wince = smooth(.67,.85,t)*(1-smooth(1.18,1.56,t));
  p[C.elbowL] += .28*wince;
  p[C.shrugL] += wince*.115;
  p[C.head+2] += .32*wince*read(recover,(t-.53)/.98,11);
  pitch(p,rise,(t-1.68)/.88,.41*smooth(1.77,2.03,t)*(1-smooth(2.24,2.51,t)));
}

export function recoil(t: number, p: Pose) {
  const f = (t-.14)/.9, w = smooth(.14,.41,t)*(1-smooth(.89,1.26,t));
  p[C.shrugL] += .21*w*read(recover,f,13);
  p[C.head+2] += .43*w*read(recover,f,11);
  p[C.head] += .26*w*(read(recover,f,9)-.54);
  p[C.torso+2] += .145*w*read(recover,f,8);
  pitch(p,rise,(t-1.46)/.87,.31*smooth(1.46,1.85,t)*(1-smooth(2.04,2.29,t)));
}
