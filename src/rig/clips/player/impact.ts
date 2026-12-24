import { C, newPose, type Pose } from '../../pose.ts';
import type { Actor } from '../../../core/types.ts';
import { clamp, lerp, smooth, wrap, qweapon, set3, vec, quat, qlerp } from '../../math.ts';
import { sampleDense } from '../../clip.ts';
import { responses } from './responses.ts';

type Reaction = keyof typeof responses;
export function isReaction(name?: string): name is Reaction {
  return name === 'hitHeavy' || name === 'hitLight' || name === 'blockHeavy' || name === 'knockdown';
}

// Responses live in the plane of the applied force. The two solves span
// belt to shoulder. Angular impulse around the spine is r cross F, with r
// measured at the actual hit. Use the preceding pose as the initial state.
export class Impact {
  age = -1;
  private name: Reaction = 'hitHeavy';
  private low = new Float64Array(8);
  private high = new Float64Array(8);
  private startPose = newPose();
  private dx = 0; private dz = 0; private level = 0; private spin = 0;
  private rootX = 0; private rootZ = 0; private facing = 0;

  private load = 0;
  private leg = 0;
  private bare = false;
  private poseQ = quat();
  private bladeQ = quat();
  private blade = vec();
  private sole = [vec(),vec()];
  private edge = vec();

  // A visible sweep makes a stationary swordsman set his weight on the
  // back foot. An actual hit is not required. Range, averted eyes, a
  // stride or an action can all interrupt the preparation.
  gather(p: Pose, self: Actor, foe: Actor, guard: number, walking: number, dt: number) {
    const move = foe.clip;
    let target = 0;
    if (move === 'p1.sweepR' || move === 'p1.sweepL') {
      const dx = foe.x-self.x, dz = foe.z-self.z, d = Math.hypot(dx,dz);
      const front = (dx*Math.sin(self.yaw)+dz*Math.cos(self.yaw))/Math.max(.1,d);
      const lead = (move === 'p1.sweepR' ? 1 : .62) - foe.time;
      target = smooth(.34,.81,front) * (1-smooth(4.5,6.6,d)) *
        (1-smooth(.04,.62,walking)) * (1-smooth(.03,.34,lead))*smooth(-.32,-.11,lead);
    }
    this.load += (target-this.load) * (1-Math.exp(-dt*(target>this.load?24:13)));
    const k = this.load;
    if (k < .001) return;
    const sword = k*(1-guard);
    p[C.hips] -= .072*k; p[C.hips+1] -= .123*k; p[C.hips+2] -= .13*k;
    p[C.hipsR] -= .14*k;
    p[C.torso] -= .32*k; p[C.torso+1] += .18*k; p[C.torso+2] += .11*k;
    p[C.shrugL] += .24*k; p[C.shrugR] -= .09*k;
    p[C.off+1] += .176*sword; p[C.off+2] += .089*sword;
    p[C.main+1] += .194*sword; p[C.main+2] += .091*sword;
    p[C.elbowR] += .31*sword;
    if (p[C.attach] > .95) {
      // Lift the heavy point behind him, turning both wrists together.
      this.pitchBlade(p,.514*sword);
    }
  }

  private pitchBlade(p: Pose, angle: number) {
    const a=C.mainQ, c=Math.cos(.5*angle), s=Math.sin(.5*angle);
    const x=p[a], y=p[a+1], z=p[a+2], w=p[a+3];
    p[a]=c*x+s*w; p[a+1]=c*y-s*z; p[a+2]=c*z+s*y; p[a+3]=c*w-s*x;
  }

  release() { this.load = 0; }
  get swept() { return this.leg !== 0 && this.age >= 0; }

  start(name: Reaction, p: Pose, yaw: number, rx: number, rz: number,
        dx: number, dz: number, x: number, y: number, z: number, move?: string, stance?: string) {
    this.age = 0; this.name = name; this.dx = dx; this.dz = dz;
    this.rootX = rx; this.rootZ = rz; this.facing = yaw + p[C.turn];
    this.startPose.set(p);
    // The near leg is swept out from under him. The other heel
    // must overtake the belt to have any chance of stopping it.
    const across = dx*Math.cos(this.facing)-dz*Math.sin(this.facing);
    this.leg = name === 'hitHeavy' && (move === 'sweepR' || move === 'sweepL')
      ? (across < 0 ? -1 : 1) : 0;
    this.bare = stance === 'gs';
    this.level = smooth(.9, 1.46, y - p[C.hips+1]);
    this.spin = clamp(((z-rz)*dx - (x-rx)*dz) * 1.9, -.48, .48);
  }

  // Tilt the local vertical in the force direction even when the
  // shoulders are turned away from the pelvis.
  private tilt(p: Pose, at: number, x: number, z: number, angle: number) {
    const c = Math.cos(p[at]), s = Math.sin(p[at]);
    p[at+1] += angle*(z*c + x*s);
    p[at+2] -= angle*(x*c - z*s);
  }

  // The fifth hold interval straddles the change from .45 to full
  // playback. Ease the interpolation speed through that interval,
  // preserving the two fixed poses and the simulation clock.
  present(alpha: number) {
    if (this.name !== 'hitHeavy' || Math.round(this.age*60) !== 5) return alpha;
    return alpha + .86*alpha*(1-alpha);
  }

  apply(p: Pose, yaw: number, rx: number, rz: number, dt: number) {
    this.age += dt;
    const pair = responses[this.name], t = this.age;
    const k = t * 60, a = this.low, b = this.high, start = this.startPose;
    if (k >= pair[0].last) {
      if (this.leg && k < 62) this.catch(p, yaw, rx, rz, t);
      else this.age = -1;
      return;
    }
    sampleDense(pair[0], k, a); sampleDense(pair[1], k, b);
    for (let j = 0; j < 8; j++) a[j] = lerp(a[j], b[j], this.level);
    const guard = this.name === 'blockHeavy', fall = this.name === 'knockdown', light = this.name === 'hitLight';
    const restore = smooth(.045, light ? .17 : fall ? .16 : .224, t);
    const tail = 1 - smooth(light ? .14 : .21, pair[0].last/60, t);
    // A facing change requested by combat takes effect as he catches
    // himself. Until then rotation comes from the moment of the blow.
    const yawHold = 1 - smooth(light ? .11 : .17, pair[0].last / 60, t);
    p[C.turn] += yawHold * wrap(this.facing - yaw - p[C.turn]);
    const facing = yaw + p[C.turn], c = Math.cos(facing), s = Math.sin(facing);
    const x = this.dx*c - this.dz*s, z = this.dz*c + this.dx*s;
    const turn = this.spin * smooth(0, .132, t) * tail;
    for (let j = C.hips; j < C.main; j++) p[j] = lerp(start[j], p[j], restore);
    for (let j = C.hipsR; j <= C.head; j += 3)
      p[j] += yawHold * wrap(start[j]-p[j]);
    p[C.look] = lerp(start[C.look], p[C.look], restore) * (1 - smooth(0, .05, t)*tail);
    p[C.hips] += x*a[0]; p[C.hips+2] += z*a[0]; p[C.hips+1] += a[4];
    p[C.hipsR] += .44*turn; p[C.torso] += turn; p[C.head] += turn*smooth(.06, .185, t);
    this.tilt(p, C.hipsR, x, z, a[1]);
    this.tilt(p, C.torso, x, z, a[2]);
    this.tilt(p, C.head, x, z, a[3]);
    p[C.main] += x*a[5]; p[C.main+2] += z*a[5];
    p[C.off] += x*a[6]; p[C.off+2] += z*a[6];

    if (fall) {
      // Let the struck shoulder lead before rolling onto the back plate.
      p[C.tumble] *= smooth(.035, .183, t);
      p[C.tumbleRoll] -= x*.28*smooth(.035, .22, t)*tail;
      return;
    }
    const heavy = this.name === 'hitHeavy';
    const brace = heavy ? smooth(0, .027, t)*(1-smooth(.048, .127, t)) : 0;
    if (heavy) {
      // Meet the load on the high shoulder while both hands still
      // support the blade. The outside knee takes the belt's weight.
      p[C.shrugL] += .28*brace;
      p[C.shrugR] -= .17*brace;
      p[C.torso+1] += .23*brace;
      p[C.head+1] += .16*brace;
      p[C.main+1] += .13*brace;
      p[C.main+2] -= .08*brace;
      // The heavy point drops as the gauntlet is carried up and
      // across. By the catch the hand has turned the blade over.
      if(start[C.attach]>.95)
        this.pitchBlade(p,-.51*smooth(0,.057,t)*(1-smooth(.063,.175,t)));
    }
    if (!guard) {
      // Pull the empty hand free. The sword's inertia keeps that wrist
      // low for longer, even when a heavy blade starts in both hands.
      const release = (heavy ? smooth(.041,.158,t) : smooth(.012,.113,t)) * tail;
      p[C.attach] *= 1-release;
      p[C.off] = lerp(p[C.off], .485 + x*a[6], release);
      p[C.off+1] += (light ? .16 : .155)*release;
      p[C.main+1] -= .14*smooth(.011, .095, t)*(1-smooth(.11, .22, t));
      p[C.shrugL] += .11*release;
      p[C.shrugR] -= .32*release;
    }
    // Carry each boot from its world plant, across the hold, then give
    // the catch back to the ordinary step track. No change to the root.
    const angle = wrap(this.facing - facing), co = Math.cos(angle), si = Math.sin(angle);
    const u = this.rootX-rx, v = this.rootZ-rz;
    const air = smooth(.015, light ? .073 : .128, t);
    for (let side = 0; side < 2; side++) {
      const f = side ? C.footR : C.footL;
      // The rear boot reaches past his belt. Its keyed heel plant
      // takes over as the other leg is still falling.
      const landing = this.name === 'hitHeavy' && side ? 1 - smooth(.113, .318, t) : tail;
      const lead = .5 + (side ? -x : x)*.5;
      const letGo = heavy ? smooth(.004+.035*lead,.068+.025*lead,t) :
        smooth(.004 + .014*lead, .055 + .012*lead, t);
      const shift = a[7] + (lead-.54)*.23*smooth(.064, .18, t);
      const ox = co*start[f]+si*start[f+1], oz = co*start[f+1]-si*start[f];
      const px = lerp(ox + u*c-v*s, ox + shift*x, air);
      const pz = lerp(oz + u*s+v*c, oz + shift*z, air);
      const rise = (guard ? .074 : light ? .153 : .084 + Math.max(0,a[4])) + .056*(1-lead);
      p[f] = lerp(p[f], px, landing); p[f+1] = lerp(p[f+1], pz, landing);
      p[f+2] = lerp(p[f+2], lerp(start[f+2], rise, letGo), landing);
      p[f+3] = lerp(p[f+3], start[f+3]+angle, landing);
      p[f+4] = lerp(p[f+4], lerp(start[f+4], guard ? -.19 : .47-.73*lead*smooth(.06,.2,t), letGo), landing);
    }

    if (this.leg) this.catch(p, yaw, rx, rz, t);
  }

  // The combat root carries the impulse. Lower the centre of mass
  // along a ballistic arc and absorb it over the ankle, knee and hand.
  // The heel first touches at tick 16, slides until tick 28, then holds
  // the ground as the other leg gets under the pelvis again.
  private catch(p: Pose, yaw: number, rx: number, rz: number, t: number) {
    const side=this.leg, start=this.startPose;
    const down=smooth(.11,.445,t), rise=smooth(.55,.95,t);
    const bend=smooth(.115,.49,t)*(1-smooth(.548,.935,t));
    const twist=smooth(.032,.305,t)*(1-smooth(.51,.922,t));
    const base=smooth(.014,.171,t)*(1-smooth(.58,.934,t));
    const face=yaw+p[C.turn], c=Math.cos(face), s=Math.sin(face);
    const x=this.dx*c-this.dz*s, z=this.dx*s+this.dz*c;
    const u=this.rootX-rx, v=this.rootZ-rz;
    const rootX=u*c-v*s,rootZ=u*s+v*c;
    const ahead=smooth(.032,.158,t)*(1-smooth(.252,.477,t));
    p[C.hips]=lerp(p[C.hips],x*.245*ahead+side*.095*down*(1-smooth(.658,.81,t)),base);
    p[C.hips+2]=lerp(p[C.hips+2],z*.203*ahead-.025*down,base);
    // At full extension the centre of the pelvis is 97 cm high.
    const drop=Math.max(0,t-.089);
    const fall=Math.min(.371,.26*drop+4.905*drop*drop);
    const yieldKnee=smooth(.305,.455,t)*(1-smooth(.477,.666,t));
    p[C.hips+1]=lerp(p[C.hips+1],-.202-fall-.067*yieldKnee+.18*rise-.106*ahead,base);
    p[C.hipsR]=lerp(p[C.hipsR],side*(.21+.055*twist),base);
    p[C.hipsR+1]=lerp(p[C.hipsR+1],.24+.51*down,base);
    p[C.hipsR+2]=lerp(p[C.hipsR+2],-.32*side*ahead,base);
    p[C.torso]=lerp(p[C.torso],side*.75*twist-.23*down,base);
    p[C.torso+1]=lerp(p[C.torso+1],.19*ahead+1.50*down,base);
    p[C.torso+2]=lerp(p[C.torso+2],side*.75*ahead-.39*down,base);
    p[C.head]=lerp(p[C.head],side*.28*twist,base);
    p[C.head+1]=lerp(p[C.head+1],-.21*ahead+1.24*smooth(.2,.51,t),base);
    p[C.head+2]=lerp(p[C.head+2],side*.43*ahead-.32*down,base);
    p[C.look]*=1-base;
    // The leg is taken first. The ribs and helm continue on their
    // old path until tension reaches them through the pelvis.
    const lag=1-smooth(.036,.136,t);
    const impulse=.112*smooth(0,.043,t);
    if(lag>0){
      for(let j=C.hips;j<C.main;j++) p[j]=lerp(p[j],start[j],lag);
      p[C.hips]+=(rootX+impulse*x)*lag;
      p[C.hips+2]+=(rootZ+impulse*z)*lag;
      this.tilt(p,C.hipsR,x,z,-1.65*impulse*lag);
      this.tilt(p,C.torso,x,z,-1.05*impulse*lag);
      this.tilt(p,C.head,x,z,-.23*impulse*lag);
    }
    const plant=smooth(.186,.382,t)*(1-smooth(.57,.75,t));
    for(let i=0;i<2;i++){
      const f=i?C.footR:C.footL, d=i?-1:1;
      const catchFoot=d===side;
      const w=smooth(.008,.084,t)*(1-smooth(catchFoot?.86:.58,catchFoot?1:.808,t));
      const travel=catchFoot?smooth(.027,.257,t):smooth(.01,.275,t);
      const slide=catchFoot?smooth(.259,.469,t):0;
      const reach=catchFoot?.44-.065*slide:.258;
      const fwd=catchFoot?.085+.1*slide:-.53+.042*rise;
      const lock=catchFoot?smooth(.134,.302,t):0;
      const slideTo=1.722+.210*slide;
      const ox=lerp(start[f]+rootX*(1-smooth(.018,.124,t)),d*reach,travel);
      const oz=lerp(start[f+1]+rootZ*(1-smooth(.018,.124,t)),fwd,travel);
      p[f]=lerp(p[f],ox+lock*clamp(rootX+slideTo*x,-.28,.28),w);
      p[f+1]=lerp(p[f+1],oz+lock*clamp(rootZ+slideTo*z,-.28,.28),w);
      // When the knee bears his weight the tucked boot trails it.
      // Let the heel swing through while the shin absorbs the fall.
      const air=catchFoot? .128*smooth(.004,.119,t)*(1-smooth(.145,.286,t)) :
        .37*smooth(.002,.12,t)*(1-smooth(.129,.367,t))+.097*smooth(.211,.354,t)*(1-smooth(.531,.66,t))+.103*smooth(.546,.655,t)*(1-smooth(.66,.765,t));
      // Keep the skid foot loaded until the tucked boot has come
      // forward. He can only take the last step from that support.
      const step=catchFoot?.055*smooth(.875,.929,t)*(1-smooth(.936,1,t)):0;
      p[f+2]=Math.max(lerp(p[f+2],air,w),air*smooth(.002,.034,t))+step;
      p[f+3]=lerp(p[f+3],lerp(start[f+3],d*(catchFoot?.54:.14),travel),w);
      p[f+4]=lerp(p[f+4],catchFoot?-.29*smooth(.052,.179,t)*(1-smooth(.229,.305,t)):
        1.14*smooth(.016,.263,t)*(1-smooth(.572,.861,t)),w);
      if(!catchFoot)p[i?C.kneelR:C.kneelL]=plant;
      // Static friction acts in world space at the toe. A planted
      // foot must not follow the rest of the turn of the pelvis.
      const yaw=face+p[f+3], foot=this.sole[i];
      const wx=rx+p[f]*c+p[f+1]*s+.145*Math.sin(yaw)+d*.006*Math.cos(yaw);
      const wz=rz-p[f]*s+p[f+1]*c+.145*Math.cos(yaw)-d*.006*Math.sin(yaw);
      const dx=wx-foot[0],dz=wz-foot[2];
      const grip=t>.155 && t<.975 && p[f+2]<.033 && foot[1]<.033;
      const slip=grip ? Math.max(0,1-.0164/(Math.hypot(dx,dz)||1)) : 0;
      p[f]-=slip*(dx*c-dz*s);p[f+1]-=slip*(dz*c+dx*s);
      foot[0]=wx-slip*dx;foot[1]=p[f+2];foot[2]=wz-slip*dz;
    }
    // The sword stays outside the thighs. Plant the free gauntlet
    // on the wet stone. A shield or second blade takes the load on
    // its rim instead, with the fist above the water.
    const palm=smooth(.077,.396,t)*(1-smooth(.553,.782,t));
    p[C.attach]*=1-smooth(.024,.126,t)*(1-smooth(.754,.999,t));
    // World plant follows the last short skid of the gauntlet.
    const anchored=smooth(.302,.459,t)*(1-smooth(.54,.658,t));
    p[C.offRoot]=lerp(p[C.offRoot],1,palm);
    p[C.off]=lerp(p[C.off],.422+side*.102+anchored*clamp(rootX+1.903*x,-.20,.20),palm);
    p[C.off+1]=lerp(p[C.off+1],this.bare?.004:.33,palm);
    p[C.off+2]=lerp(p[C.off+2],.491+anchored*clamp(rootZ+1.903*z,-.20,.20),palm);
    p[C.palmL]=this.bare?palm:0;
    p[C.curlL]*=1-palm;
    p[C.elbowL]=lerp(p[C.elbowL],.18,palm);
    // When an interrupted cut has already crossed the body, take the
    // guard above the visor before bringing it back to the right side.
    if (this.bare && start[C.main] > .08) {
      const across=smooth(.08,.36,start[C.main])*smooth(.021,.091,t)*(1-smooth(.114,.206,t));
      p[C.main+1] += 0.8*across;
    }
    const trail=smooth(.025,.205,t)*(1-smooth(.572,.91,t));
    p[C.main]=lerp(p[C.main],-.575-side*.075*ahead,trail);
    p[C.main+1]=lerp(p[C.main+1],-.27+.06*down,trail);
    p[C.main+2]=lerp(p[C.main+2],.1-.34*down,trail);
    p[C.shrugL]-=.16*bend+.082*ahead;
    p[C.shrugR]-=.21*ahead;
    qweapon(this.bladeQ,set3(this.blade,-1,-.23+.16*down,-.56+.79*down),set3(this.edge,0,-1,0));
    for(let i=0;i<4;i++)this.poseQ[i]=p[C.mainQ+i];
    qlerp(this.poseQ,this.poseQ,this.bladeQ,trail);
    for(let i=0;i<4;i++)p[C.mainQ+i]=this.poseQ[i];
  }
}
