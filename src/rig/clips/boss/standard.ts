// A uniform 13 kg standard and 4 kg of wet sail gathered at the yard.
// The pivot is the lip of the socket, 18.8 cm above the spike. Positive
// angles fall away from the captain. A catch arrests momentum over time.
import { C, type Pose } from '../../pose.ts';
import { DEG, smooth } from '../../math.ts';
import type { ClipDef } from '../../clip.ts';
import type { V3 } from '../../skeleton.ts';
import { POLE, SUNK } from './hear.ts';

const length = 4.6, centre = length/2 - (1.35 - 1.88*SUNK), cloth = 3.72;
const inertia = 13*(length*length/12 + centre*centre) + 4*cloth*cloth;
const acceleration = 9.81*(13*centre + 4*cloth)/inertia;
type Stroke = { start: number; stop: number; angle: (t: number) => number };

// Integrate I theta'' = m g r sin(theta). Shoot for the chosen interception
// once when the clip loads. Return the entire path at the simulation rate.
export function drop(start: number, catchAt: number, degrees: number, give: number, stop: number): Stroke {
  const frames = Math.round(60*(catchAt-start)), theta = new Float64Array(frames+1);
  const dt = 1/240, tip = .08;
  function fly(w: number) {
    let a = theta[0] = w*tip*.5;
    for (let n=1; n<=frames; n++) {
      for (let k=0; k<4; k++) {
        w += .5*dt*acceleration*Math.sin(a);
        a += w*dt;
        w += .5*dt*acceleration*Math.sin(a);
      }
      theta[n] = a;
    }
    return w;
  }
  let lo = 0, hi = 2;
  for (let i=0; i<30; i++) {
    const mid = (lo+hi)/2;
    fly(mid);
    if (theta[frames] < degrees*DEG) lo=mid; else hi=mid;
  }
  const speed = fly((lo+hi)/2), peak = theta[frames]+speed*give/3;
  return { start: start-tip, stop, angle(t) {
    if (t <= start-tip || t >= stop) return 0;
    if (t < start) return theta[0]*((t-start+tip)/tip)**2;
    if (t < catchAt) {
      const x = Math.min(frames,(t-start)*60), i = Math.min(frames-1, Math.floor(x));
      return theta[i]+(x-i)*(theta[i+1]-theta[i]);
    }
    if (t < catchAt+give) return peak-speed*give/3*(1-(t-catchAt)/give)**3;
    // Heave. The yard goes just past vertical and comes back.
    const u = (t-catchAt-give)/(stop-catchAt-give);
    return peak*(1-1.024*smooth(0,.81,u)+.024*smooth(.81,1,u));
  }};
}

const sx = -Math.sin(.35), sz = Math.cos(.35);
export const upright = { at: [POLE[0],SUNK,POLE[1]] as V3, tip: [0,1,0] as V3, edge: [0,0,1] as V3 };
export function leaned(a: number) {
  const s = Math.sin(a), c = Math.cos(a);
  // Apply one rotation about the pivot to hand positions, shaft and yard.
  const tip: V3 = [sx*s,c,sz*s], edge: V3 = [sx*sz*(c-1),-sz*s,1+sz*sz*(c-1)];
  const at: V3 = [POLE[0]+SUNK*tip[0],SUNK*c,POLE[1]+SUNK*tip[2]];
  return {at,tip,edge};
}
export function track(...strokes: Stroke[]) {
  const hold: NonNullable<ClipDef['hold']> = [];
  for (const {start,stop,angle} of strokes)
    for (let i=Math.ceil(start*60); i<=Math.ceil(stop*60); i++)
      hold.push([i/60,'standard',leaned(angle(i/60))]);
  return hold;
}

// While his fingers still reach for the stock, the authored coordinates
// describe the glove relative to the upright shaft. Swing its grip centre
// and its wrist together, leaving the offset from the wood independent.
export function follow(stroke: Stroke, t: number, p: Pose, weight = 1) {
  const angle = stroke.angle(t)*weight;
  if (!angle) return;
  const r=p[C.main+1], s=Math.sin(angle);
  p[C.main] += r*s*sx; p[C.main+1] = r*Math.cos(angle); p[C.main+2] += r*s*sz;
  const i=C.mainQ, x=p[i], y=p[i+1], z=p[i+2], w=p[i+3];
  const a=Math.sin(angle/2), b=Math.cos(angle/2), u=a*sz, v=-a*sx;
  p[i]=b*x+u*w-v*y; p[i+1]=b*y+v*x-u*z;
  p[i+2]=b*z+v*w+u*y; p[i+3]=b*w-u*x-v*z;
}
