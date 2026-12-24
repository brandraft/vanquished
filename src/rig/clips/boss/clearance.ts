import type { Actor, Vec3 } from '../../../core/types.ts';
import { C, type Pose } from '../../pose.ts';
import { WEAPONS } from '../../skeleton.ts';
import type { Solver } from '../../solver.ts';
import { clamp, cross, dot, norm, qaxis, qmul, qrot, quat, set3, smooth, vec, type F } from '../../math.ts';

const up = vec(0,1,0);
// Radii at the player's moving armour. Work in world space until
// after predicting the approach so a turn of the boss is not a dodge.
const armour = [
  ['hips',.19], ['spine1',.19], ['chest',.225], ['neck',.155], ['head',.173],
  ['upperArmL',.126], ['upperArmR',.126], ['thighL',.133], ['thighR',.133],
  ['shinL',.126], ['shinR',.126], ['footL',.101], ['footR',.101],
] as const;
const angles = [0.58, .23, .092, .037, .015];
// Constrain the direction about the controlling hand, not the two ends
// separately. Cover the cuirass, skirt and loaded legs with overlapping
// balls. Search in the tangent plane of the shaft. Only used when a cut
// is interrupted, or the resting weapon needs to slip off the adversary.
export class ShaftGuide {
  interrupt = false;
  private balls = new Float64Array(32*4);
  private used = 0;
  private origin = vec();
  private last = vec();
  private goal = vec();
  private best = vec();
  private axis = vec();
  private q = quat();
  private tilt = quat();
  private lo = 0; private hi = 0;
  private cost = Infinity;
  private sword = false;

  private yielding = vec();
  private rate = vec();
  private bend = 0;
  private curve = 0;
  private skirt = 0;
  private bone = {p:[0,0,0] as Vec3, q:[0,0,0,1] as [number,number,number,number]};
  private outside = new Float64Array(armour.length * 3);
  private tracked = false;
  private contact = new Float64Array(armour.length * 3);
  private give = 0;
  private wrist = vec();
  private speed = vec();
  private pressure = vec();

  reset() {
    this.yielding.fill(0); this.rate.fill(0);
    this.bend = this.curve = this.skirt = this.give = 0;this.tracked=false;
  }

  // A sidestep can still be in progress when the next animation
  // begins. Carry just this correction across the blend, with a
  // bounded acceleration and enough distance to brake to rest.
  // First three components are the grip offset in metres, then the
  // other hand's slide and the vector part of the wrist rotation.
  private offset = new Float64Array(7);
  private velocity = new Float64Array(7);
  private target = new Float64Array(7);

  clear() {
    this.interrupt = false;
    this.target.fill(0); this.last.fill(0); this.pressure.fill(0);
    this.outside.fill(0); this.contact.fill(0);
    this.reset(); this.velocity.fill(0); this.offset.fill(0); this.wrist.fill(0); this.speed.fill(0);
  }

  apply(p: Pose, u: number, advance: boolean) {
    const x=this.offset, v=this.velocity, end=this.target;
    if(advance)for(let j=0;j<x.length;j++){
      const d=end[j]-x[j], a=j<4?.013:.0036;
      const n=Math.max(1,Math.ceil(Math.sqrt(.25+2*Math.abs(d)/a)-.5));
      const speed=d/n+Math.sign(d)*(n-1)*a*.5;
      v[j]+=clamp(speed-v[j],-a,a);
      x[j]+=v[j];
    }
    end.fill(0);
    for(let j=0;j<3;j++)p[C.main+j]+=x[j]/u;
    p[C.offSlide]+=x[3]/u;
    const q=this.q, t=this.tilt;
    const r=x[4]*x[4]+x[5]*x[5]+x[6]*x[6];
    if(r<1e-14)return;
    t[0]=x[4];t[1]=x[5];t[2]=x[6];t[3]=Math.sqrt(Math.max(0,1-r));
    for(let i=0;i<4;i++)q[i]=p[C.mainQ+i];
    qmul(q,t,q);
    for(let i=0;i<4;i++)p[C.mainQ+i]=q[i];
  }

  // Outside a strike the player can walk into the ferrule or the haft.
  // A long lever yields mostly at the wrist, a short one at the elbow.
  // Work in the same space as the arm targets and solve both hands after.
  shed(s: Solver, p: Pose, x: number, z: number, weight: number, advance: boolean, name: string, owner: Actor, foe?: Actor, cutting = false) {
    const u=s.u, axis=this.goal, q=this.q, slide=p[C.slide]*u;
    for(let j=0;j<4;j++)q[j]=p[C.mainQ+j];
    qrot(axis,q,up);
    const h=this.origin;
    for(let j=0;j<3;j++)h[j]=p[C.main+j]*u+s.S0[j]*(1-p[C.mainRoot]);
    const a=axis[0], b=axis[1], c=axis[2];
    const weapon=s.offGrip===WEAPONS.bossSword.off ? WEAPONS.bossSword : WEAPONS.standard;
    let near=.57, lever=0, sx=0, sz=0;
    const tracked=foe && Math.abs(x)<4.3 && Math.abs(z)<4.3;
    const yaw=owner.yaw+p[C.turn], co=Math.cos(yaw), sn=Math.sin(yaw);
    for(let i=0;i<(tracked?armour.length:5);i++){
      let px=x, py=.55+.295*i, pz=z, margin=0;
      if(tracked){
        const [name,r]=armour[i],k=3*i;
        foe.bone(name,this.bone);
        const f=this.bone.p,m=this.outside;
        const u=f[0]-owner.x, v=f[2]-owner.z;
        px=u*co-v*sn; py=f[1]; pz=u*sn+v*co;
        margin=r-.125;
        if(this.tracked){
          const dx=f[0]-m[k],dy=f[1]-m[k+1],dz=f[2]-m[k+2];
          const scale=Math.min(3.5,.265/(Math.sqrt(dx*dx+dy*dy+dz*dz)+.00001));
          px+=(dx*co-dz*sn)*scale;py+=dy*scale;pz+=(dx*sn+dz*co)*scale;
        }
        this.contact[k]=px;this.contact[k+1]=py;this.contact[k+2]=pz;
        if(advance){m[k]=f[0];m[k+1]=f[1];m[k+2]=f[2];}
      }
      const dx=h[0]-px,dy=h[1]-py,dz=h[2]-pz;
      const t=clamp(-(a*dx+b*dy+c*dz),weapon.pommel-slide,weapon.tip-slide);
      const ex=dx+t*a,ey=dy+t*b,ez=dz+t*c;
      const d=Math.sqrt(ex*ex+ey*ey+ez*ez)-margin;
      if(d>=near)continue;
      near=d;lever=t;sx=ex;sz=ez;
    }
    this.give=tracked && !cutting && weapon===WEAPONS.bossSword && z>-.25 ?
      weight*smooth(-.25,.18,z)*smooth(-.38,.19,c) : 0;
    if(advance)this.tracked=!!tracked;
    // With the blade down, bring the sword around the outside knee.
    // A planted pole instead pivots about the leading hand, taking the
    // counterweight out beyond his right hip as he pulls it back.
    const planted = name==='p2.quake';
    const scoop = name==='p1.slam';
    // At guard the shaft is nearly vertical. Step the whole staff
    // outside a player circling the knee. Pivoting the tip would put
    // the ferrule straight through the thigh instead.
    const carry = (name==='move'||name==='stagger') && weapon===WEAPONS.bossSword;
    // A circling opponent can reach the hanging blade from behind.
    // Turn the edge in line with the thigh before he reaches the tip.
    const behind=weapon===WEAPONS.bossSword && c<0 ?
      smooth(.10,.67,-c)*smooth(.55,.98,-x)*(1-smooth(.32,.82,z)) : 0;
    if(advance)this.skirt+=.31*(behind-this.skirt);
    const returning = name==='p2.slashR';
    const pull = (name==='p2.cleave'||name==='p2.cleaveLate') && lever<(cutting ? .15 : .35);
    const withdraw=pull && !cutting;
    // Only the counterweight can yield while a cut is still live.
    // Let the edge itself finish its full arc before redirecting it.
    if(cutting && lever>0 && !pull)weight=0;
    const rest = name==='move'||name==='stagger'||name==='p1.stomp';
    if(rest && near<.57) {
      sx=-.48;sz=z<-.08?.84:-1;lever=0;
      near=Math.max(0,(near-.21)*1.58);
    }
    // Stow the sword behind the thigh at walking speed. A long
    // hanging blade has to pass behind an approaching shield.
    if(carry && near<.57){
      // Someone behind the elbow only meets the tip. Fold the blade
      // back at the wrist, leaving the guard itself within reach.
      const shoulder=smooth(-.37,.33,z);
      sx=-(.32+.43*smooth(-1.32,-.84,x))*(1-this.skirt);sz=-1;lever=0;
      near=.57-(.57-near)*shoulder;
    }
    if(name==='p1.butt' && near<.57 && lever<0){
      sx=-1;sz=-.14;lever=-.82;
    }
    if(name==='p1.sweepL' && near<.57 && lever<0){
      sx=0;sz=-1;lever=-1.24;
    }
    if(returning && near<.57){
      // The live edge has passed. Finish with the crossguard clear
      // of the shoulder instead of dragging the pommel through it.
      sx=.14;sz=-1;lever=0;
    }
    if(pull && near<.57){
      // Break the downward line at the elbow, drawing the short
      // end of the grip around the outside of the opponent.
      sx=-1;sz=withdraw ? -.29 : -.16;lever=0;
      if(withdraw)near=Math.max(-.12,(near-.265)*1.8);
    }
    if(scoop && near<.57){
      sx=1;sz=0;lever=1;
    }
    if(planted && near<.57){
      sx=-.76; sz=.78;
      near=Math.max(0,(near-.34)*2.48);
      lever=0;
    }
    const v=this.yielding, rate=this.rate;
    // After a slam the support hand trades sides. Carry the amount
    // of displacement into the outside guard, never its old normal.
    if(rest && v[0]>0){v[0]=-v[0];rate[0]=0;}
    if(advance){
      // Once it starts going round one side, follow that side until
      // they separate. Otherwise a dash can flip the normal in a tick.
      const last=Math.hypot(v[0],v[2]);
      if(!carry && last>.045 && sx*v[0]+sz*v[2]<0){sx=v[0];sz=v[2];}
      const n=Math.max(.027,Math.hypot(sx,sz));
      const k=clamp((.57-near)*1.18,0,planted ? .68 : carry ? .254+.104*smooth(-1.32,-.84,x) : rest ? .62 : withdraw ? .718 : pull || returning ? .45 : .30)/n;
      // Narrow the allowed target as the hilt retracts past the thigh.
      // Projecting the hand itself would snap it sideways.
      const narrow=weapon===WEAPONS.standard && !scoop && !rest;
      const space=narrow?1-smooth(-.035,.45,-h[0]):1;
      const sideLimit=name==='p1.sweepL' ? -.31+.102*smooth(.48,.91,b) : -.31;
      const side=narrow?clamp(sx*k,sideLimit,.025+.30*space):sx*k;
      // On the left return the short end travels under the ribs.
      // Keep it in front of the breastplate while the hands draw in.
      const setback=name==='p1.sweepL' ? .012+.053*smooth(.08,.66,b) : .065;
      const front=narrow?Math.max(sz*k,-setback-.26*space):sz*k;
      rate[0]+=clamp(.26*(side-v[0])-.69*rate[0],-.023,.023);
      rate[2]+=clamp(.26*(front-v[2])-.69*rate[2],-.023,.023);
      v[0]+=rate[0];v[2]+=rate[2];
      this.curve+=clamp(.23*(lever-this.bend)-.66*this.curve,-.19,.19);
      this.bend+=this.curve;
    }
    const r=this.bend;
    const lean=weight/(1+.82*r*r);
    // A close attacker can squeeze the returning hilt into the
    // swordsman's own leg. Free it toward his weapon side.
    if (weapon===WEAPONS.bossSword && !planted && !rest && !returning) {
      v[0]=Math.min(.022,v[0]);v[2]=Math.max(-.021,v[2]);
    }
    if (name==='p1.sweepR') {
      v[0]=Math.max(-.015,v[0]);v[2]=Math.max(-.019,v[2]);
    }
    if(withdraw){
      // Pull the crossguard through the space beside his knee. A
      // blocked elbow must also rise to clear a shoulder over the grip.
      this.target[0]=lean*v[0];this.target[1]=-.26*v[0]*lean;
      this.target[2]=lean*(v[2]-.048*v[0]);
    } else if(returning){
      this.target[1]=-1.13*v[2]*lean;
      this.target[2]=-1.21*v[2]*lean;
    } else if (name==='p1.slam') {
      const low = clamp((.20-b)*4,0,1);
      const returnToGuard=clamp((b-.86)*8,0,1);
      this.target[0]=(1.10+.82*low-3.27*returnToGuard)*Math.abs(v[0])*lean;
      // Clear a close shield on the right hip with the butt of the
      // pole. The hands must pull back before the spike descends.
      this.target[2]=-(.83+1.12*smooth(.24,.52,b)*(1-smooth(.8,.99,b)))*Math.abs(v[0])*lean;
      this.target[3]=.34*Math.abs(v[0])*lean;
    } else {
      // A player diving under the planted pole drives the grip back.
      // Keep that load outside the right elbow while his knee is up.
      const elbow = name==='p1.stomp' ? .097*smooth(.105,.32,-v[2])*(1-smooth(.025,.143,-v[0]))*smooth(.06,.39,-z) : 0;
      this.target[0]=lean*(v[0]-elbow);
      // The resting haft now stops the fighter too. Leave some reach
      // at the elbow instead of locking it straight on the way to guard.
      const brace = name==='p1.stomp' ? .22*smooth(.048,.23,z)*smooth(.29,.55,-v[2])*smooth(.076,.23,-v[0]) : 0;
      this.target[2]=rest ? Math.min(.24,lean*(v[2]-brace)) : lean*v[2];
    }
    // Level the iron before the ferrule passes his face.
    const gain=withdraw ? .35*lean : (name==='p1.butt' ? 2.11 : name==='p1.sweepL' ? 1.23 : scoop ? 2.27 - .62*clamp((b-.72)*4,0,1) : .82)*r*lean;
    // Near the back of the thigh the point needs to remain tucked
    // even through the handover to walking. Farther out, open the
    // wrist with the next move so the elbow can still lead the cut.
    const close=smooth(-1.82,-1.32,x)*smooth(.05,.55,-z);
    const skirt=this.skirt*(cutting ? weight : Math.max(weight,close));
    // The lower spike of the upright staff must pass behind the
    // approaching boot before the wrist can draw up for the jab.
    const tuck=rest && !carry && b>.74 && c<0 ?
      smooth(.74,.91,b)*smooth(.13,.41,-c)*smooth(.09,.55,z)*Math.max(0,-v[2]) : 0;
    if(Math.abs(gain)+skirt+tuck>.00001){
      const t=this.best;
      norm(t,set3(t,a+gain*v[0]-(1.05+.08*close)*a*skirt,b,c+gain*v[2]-.24*skirt+.66*tuck));
      const w=clamp(dot(axis,t),-1,1);
      if(w>.9999999)return;
      norm(this.axis,cross(this.axis,axis,t));
      qaxis(this.tilt,this.axis,Math.acos(w));
      for(let i=0;i<3;i++)this.target[i+4]=this.tilt[i];
    }
  }

  // The main hand can hit its reach limit. Project the remaining
  // contacts onto wrist rotation about the *solved* grip. A light
  // brush moves the point first, with the elbow following behind.
  deflect(s: Solver, p: Pose, advance: boolean) {
    const w=this.wrist,v=this.speed,r=this.pressure;
    const q=this.q,t=this.tilt;
    if(advance){
      r.fill(0);
      if(this.give>0){
        const weapon=s.offGrip===WEAPONS.bossSword.off?WEAPONS.bossSword:WEAPONS.standard;
        const c=Math.cos(p[C.turn]),sn=Math.sin(p[C.turn]),g=s.gripP[1];
        const gx=g[0]*c-g[2]*sn,gz=g[2]*c+g[0]*sn;
        const axis=this.axis;
        qrot(axis,s.gripQ[1],up);
        const a=axis[0]*c-axis[2]*sn,b=axis[1],d=axis[2]*c+axis[0]*sn;
        let best=0;
        for(let k=0;k<armour.length;k++){
          const x=gx-this.contact[3*k],y=g[1]-this.contact[3*k+1],z=gz-this.contact[3*k+2];
          const u=clamp(-a*x-b*y-d*z,weapon.pommel,weapon.tip),lever=u-p[C.slide]*s.u;
          const X=x+a*u,Y=y+b*u,Z=z+d*u;
          const L=Math.sqrt(X*X+Y*Y+Z*Z);
          const gap=armour[k][1]+.094-L;
          if(gap<=best || Math.abs(lever)<.22)continue;
          best=gap;
          const k1=.46*gap/(Math.max(.035,L)*lever);
          set3(r,(b*Z-d*Y)*k1,(d*X-a*Z)*k1,(a*Y-b*X)*k1);
        }
      }
      const n=Math.hypot(r[0],r[1],r[2]);
      for(let j=0;j<3;j++){
        const goal=n>0 ? clamp((w[j]+r[j])*this.give,-.13,.13) : 0;
        v[j]+=clamp(.38*(goal-w[j])-.83*v[j],-.0045,.0045);
        w[j]+=v[j];
      }
    }
    const m=dot(w,w);
    if(m<1e-14)return;
    for(let j=0;j<3;j++)t[j]=w[j];
    t[3]=Math.sqrt(1-m);
    for(let j=0;j<4;j++)q[j]=p[C.mainQ+j];
    qmul(q,t,q);
    for(let j=0;j<4;j++)p[C.mainQ+j]=q[j];
  }

  begin(s: Solver) {
    qrot(this.last,s.gripQ[1],up);
  }
  private ball(a: F, radius: number, b = a, t = 0) {
    for (let i=0; i<3; i++) this.balls[this.used++] = a[i] + t*(b[i]-a[i]) - this.origin[i];
    this.balls[this.used++] = (radius+(radius>.4?.216:radius>.32?.169:.102))**2;
  }
  private test(x: number, y: number, z: number) {
    const inv=1/Math.sqrt(x*x+y*y+z*z);
    x*=inv; y*=inv; z*=inv;
    const d = 1 - this.last[0]*x - this.last[1]*y - this.last[2]*z;
    let cost = 1 - this.goal[0]*x - this.goal[1]*y - this.goal[2]*z;
    // The short sword can turn with the hand. The banner's rear
    // spike must swing well clear before the wrist crosses the body.
    // A falling sword has nine ticks to come round before the wrist
    // takes full control. Let it turn fast enough to catch the cut.
    cost += this.sword ? .13*d + 120*Math.max(0,d-.1)**2 : .20*d + 4*Math.max(0,d-.126)**2;
    const B = this.balls;
    for (let j=0; j<this.used && cost<this.cost; j+=4) {
      const a=B[j], b=B[j+1], c=B[j+2], dot=a*x+b*y+c*z;
      const t=clamp(dot,this.lo,this.hi);
      const q=B[j+3]-(a*a+b*b+c*c+t*(t-2*dot));
      if (q>0) cost+=3200*q*q;
    }
    if (cost<this.cost) { this.cost=cost; set3(this.best,x,y,z); }
  }
  guide(s: Solver, slide: number) {
    const { I,P } = s, grip=s.gripP[1], rot=s.gripQ[1];
    this.sword = s.offGrip===WEAPONS.bossSword.off;
    const weapon = this.sword ? WEAPONS.bossSword : WEAPONS.standard;
    const g = this.goal;
    qrot(g,rot,up);
    for(let j=0;j<3;j++) this.origin[j]=grip[j]+slide*g[j];
    this.lo=weapon.pommel-slide; this.hi=weapon.tip-slide;
    this.used=0;
    this.ball(P[I.hips],.445); this.ball(P[I.spine1],.41);
    this.ball(P[I.spine2],.422); this.ball(P[I.chest],.465);
    this.ball(P[I.neck],.33); this.ball(P[I.head],this.sword?.489:.465);
    for (let k=0;k<2;k++) {
      const h=P[k?I.thighR:I.thighL], knee=P[k?I.shinR:I.shinL];
      const a=P[k?I.upperArmR:I.upperArmL], b=P[k?I.forearmR:I.forearmL];
      this.ball(a,.295); this.ball(a,.23,b,.46); this.ball(a,.20,b,.82);
      this.ball(h,.329); this.ball(h,.326,knee,.36); this.ball(h,.304,knee,.7);
      this.ball(knee,.29); this.ball(knee,.253,P[k?I.footR:I.footL],.43);
      this.ball(P[k?I.footR:I.footL],.209); this.ball(P[k?I.toeR:I.toeL],.208);
    }
    this.cost=Infinity;
    this.test(g[0],g[1],g[2]);
    this.test(this.last[0],this.last[1],this.last[2]);
    this.test(0,1,.02);
    this.test(0,1,-.35);this.test(0,1,.35);
    this.test(-.39,1,0);this.test(.39,1,0);
    for(const r of angles) {
      const x=this.best[0], y=this.best[1], z=this.best[2];
      for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)for(let h=-1;h<=1;h++)
        if(j||k||h)this.test(x+j*r,y+k*r,z+h*r);
    }
    const w = clamp(dot(g,this.best),-1,1);
    if(w>.999999)return;
    norm(this.axis,cross(this.axis,g,this.best));
    qaxis(this.q,this.axis,Math.acos(w)); qmul(rot,this.q,rot);
    for(let j=0;j<3;j++)grip[j]=this.origin[j]-slide*this.best[j];
  }
}
