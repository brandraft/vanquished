import type { Actor, Vec3 } from '../../core/types.ts';
import type { Player } from './player.ts';
import type { Boss } from './boss.ts';
import { clamp, segSeg } from './math.ts';
import { WEAPONS } from '../../rig/skeleton.ts';

// Actual joint capsules in metres. The last two points on the boss
// track the ends of the weapon when it can act as a rigid obstacle.
const joints = ['hips','chest','neck','head','thighL','shinL','footL','toeL','thighR','shinR','footR','toeR'] as const;
const [hip,chest,neck,head,left,kneeL,heelL,toeL,right,kneeR,heelR,toeR] = joints.map((_,i)=>i);
const butt = joints.length, tip = butt+1;
const giant = [
  [butt,tip,.076],
  [hip,chest,.44], [chest,neck,.466], [left,right,.306],
  [left,kneeL,.29], [kneeL,heelL,.25], [heelL,toeL,.237],
  [right,kneeR,.29], [kneeR,heelR,.25], [heelR,toeR,.237],
];
const man = [
  [hip,neck,.195], [neck,head,.166],
  [left,kneeL,.14], [kneeL,heelL,.1], [left,heelL,.119],
  [right,kneeR,.14], [kneeR,heelR,.1], [right,heelR,.119],
];
const points = () => Array.from({length:tip+1}, (): Vec3 => [0,0,0]);
class Shape {
  pos = points();
  vel = points();
  tmp = {p:[0,0,0] as Vec3, q:[0,0,0,1] as [number,number,number,number]};
  read(actor: Actor, follow: boolean) {
    for(let i=0;i<joints.length;i++){
      actor.bone(joints[i],this.tmp);
      const prev=this.pos[i], delta=this.vel[i], now=this.tmp.p;
      for(let j=0;j<3;j++){
        delta[j]=follow?now[j]-prev[j]:0;
        prev[j]=now[j];
      }
    }
  }
}

export class Separation {
  private boss = new Shape();
  private player = new Shape();
  private final = new Shape();
  private at: Vec3 = [0,0,0];
  private follow = false;
  private solid = false;
  private priorX=0; private priorZ=0;
  reset() {
    this.follow = this.solid = false;
    this.priorX = this.priorZ = this.dx = this.dz = this.fx = this.fz = 0;
  }
  // Use the same contact normals and speed limits as the leg capsules.
  // A live cut belongs to the damage and evasion tests. A resting
  // staff, including the ferrule below the fist, can stop an advance.
  private readWeapon(b: Boss) {
    const r=b.run, hits=r?.m.hits;
    if (r && r.name!=='stagger' && r.name!=='stomp' && r.name!=='quake' &&
        (!hits || r.t<hits[hits.length-1].t1)) return false;
    const id=b.phase===1?'standard':'bossSword', w=WEAPONS[id];
    const a=this.boss.pos[butt],d=this.boss.pos[tip];
    const va=this.boss.vel[butt],vd=this.boss.vel[tip];
    if (!b.actor.segment(id,a,d,va,vd)) return false;
    const k=(w.pommel-w.base)/(w.tip-w.base);
    for (let j=0;j<3;j++) {
      a[j]+=k*(d[j]-a[j]);
      va[j]=a[j]-(va[j]+k*(vd[j]-va[j]));
      vd[j]=d[j]-vd[j];
    }
    return true;
  }
  dx=0; dz=0;
  fx=0; fz=0;
  // Called with this tick's solved boss and the player's last pose
  // carried by his new root. Resolve before stride plants its feet.
  resolve(p: Player, b: Boss, x0: number, z0: number) {
    if(!b.active || p.dead || p.run?.name==='critical' || (p.x-b.x)**2+(p.z-b.z)**2>12.25){
      this.follow=false; this.dx=this.dz=this.fx=this.fz=0; return;
    }
    const B=this.boss,P=this.player;
    B.read(b.actor,this.follow);
    P.read(p.actor,this.follow);
    if (!this.follow) { this.priorX=p.x; this.priorZ=p.z; }
    this.solid=this.readWeapon(b);
    this.follow=true;
    this.contact(p,b,P,false,p.x-x0,p.z-z0);
    p.x=x0+this.dx;p.z=z0+this.dz;
  }
  settle(p: Player,b: Boss) {
    if(!this.follow)return;
    this.final.read(p.actor,false);
    this.contact(p,b,this.final,true,0,0);
    p.x+=this.fx;p.z+=this.fz;
    if (p.run?.name==='roll') this.stopRoll(p);
    this.priorX=p.x; this.priorZ=p.z;
  }
  // Invulnerability protects the roll from damage. The rolling body
  // still has to travel around either boot. Stop only the inward
  // component at the line of support, retaining tangential travel.
  private stopRoll(p: Player){
    const L=this.boss.pos[heelL],R=this.boss.pos[heelR];
    const x=R[0]-L[0],z=R[2]-L[2];
    const t=clamp(((p.x-L[0])*x+(p.z-L[2])*z)/(x*x+z*z+1e-9),0,1);
    const dx=p.x-L[0]-t*x,dz=p.z-L[2]-t*z,d=Math.hypot(dx,dz);
    if (d>=.61) return;
    // Keep the side of approach when a boot is moving into a roll.
    // Use its previous position at the same point between the feet.
    const a=this.boss.vel[heelL],b=this.boss.vel[heelR];
    const ox=this.priorX-L[0]-t*x+a[0]+(b[0]-a[0])*t;
    const oz=this.priorZ-L[2]-t*z+a[2]+(b[2]-a[2])*t;
    const old=Math.hypot(ox,oz);
    // A boot already crowding the start of the roll yields gradually.
    const radius=Math.min(.61,old+.05);
    if (old>1e-6 && dx*ox+dz*oz<=0) {
      p.x+=radius*ox/old-dx; p.z+=radius*oz/old-dz;
    } else if (d<radius && d>1e-6) {
      p.x+=(radius-d)*dx/d; p.z+=(radius-d)*dz/d;
    }
  }
  private contact(p: Player,b: Boss,P: Shape,solved: boolean,x0: number,z0: number){
    const B=this.boss,hit=this.at;
    const d=Math.hypot(p.x-b.x,p.z-b.z)||1;
    const rx=(p.x-b.x)/d,rz=(p.z-b.z)/d;
    const up=p.run?.name!=='roll' && p.run?.name!=='knockdown';
    // An upright fighter holds his line. Reach beyond the planted
    // boot needs more room when lunging, turning or diving forward.
    const reaching=p.run!==null || Math.hypot(p.vx,p.vz)>.45;
    let x=0,z=0;
    for (const [i,j,r] of giant) {
      const weapon=i===butt;
      if (weapon && !this.solid) continue;
      const a=B.pos[i],d=B.pos[j],va=B.vel[i],vd=B.vel[j];
      const lx=d[0]-a[0],ly=d[1]-a[1],lz=d[2]-a[2],u=1/(lx*lx+ly*ly+lz*lz+1e-9);
      for (const [k,l,s] of man) {
        const radius=r+s+(solved?-.055:.03);
        if(segSeg(a,d,P.pos[k],P.pos[l],hit)>(radius+.244)**2)continue;
        const t=clamp(((hit[0]-a[0])*lx+(hit[1]-a[1])*ly+(hit[2]-a[2])*lz)*u,0,1);
        let nx=hit[0]-a[0]-t*lx,nz=hit[2]-a[2]-t*lz;
        const dy=hit[1]-a[1]-t*ly, dist=Math.sqrt(nx*nx+nz*nz);
        if (dist<.001) { nx=p.x-b.x; nz=p.z-b.z; }
        const inv=1/(dist<.001 ? Math.hypot(nx,nz)||1 : dist);
        nx*=inv;nz*=inv;
        // A fast knee must start carrying the player *before* it
        // crosses him. Look ahead two ticks along the contact normal.
        const vx=va[0]+t*(vd[0]-va[0]),vz=va[2]+t*(vd[2]-va[2]);
        // A passing point clears on its own. The slow part of a
        // turning weapon can pin a shoulder for the whole recovery.
        if (weapon && vx*vx+vz*vz+(va[1]+t*(vd[1]-va[1]))**2>.145**2) continue;
        const vaP=P.vel[k],vdP=P.vel[l];
        const pvx=(vaP[0]+vdP[0])*.5,pvz=(vaP[2]+vdP[2])*.5;
        const ahead=solved?0:clamp(2.35*(vx*nx+vz*nz)-1.75*(pvx*nx+pvz*nz),0,.232);
        const gap=(radius+ahead)**2-dy*dy;
        if(gap<=0)continue;
        const depth=Math.sqrt(gap)-dist-x*nx-z*nz;
        if(depth<=0 || !reaching && !solved)continue;
        // A standing body can take a lateral force through both boots.
        // Yield along the line of the drive, except on a glancing blow.
        const side=nx*rx+nz*rz;
        if(!weapon && up && !solved && side>-.15 && d[1]>.37){
          const carry=clamp(2.7*(side+.15),0,.87);
          nx+=carry*(rx-nx);nz+=carry*(rz-nz);
        }
        x+=nx*depth; z+=nz*depth;
      }
    }
    // Bound both speed and change of speed. The correction lives in
    // the simulation, shared by the weapon tests, AI and camera.
    if(solved){
      // A planted toe can stay behind while the shoulders are driven
      // away. Let the boot yield the last few millimetres under load.
      const k=Math.min(1,(up?.018:.077)/(Math.hypot(x,z)||1));
      this.fx=x*k;this.fz=z*k;
      return;
    }
    x+=x0; z+=z0;
    const v=Math.min(1,.136/(Math.hypot(x,z)||1));
    x=x*v-this.dx; z=z*v-this.dz;
    const a=reaching?Math.min(1,.052/(Math.hypot(x,z)||1)):1;
    this.dx+=x*a;this.dz+=z*a;
  }
}
