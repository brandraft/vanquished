// In the soldier's space +Z faces the Standard. Post supplies the pole's
// direction, the distance still to travel, and the two contact clocks.
import * as T from 'three'
import type { Stage } from '../core/types.ts'
import { loadBearer, pigment, STRIDE } from './legionaryForm.ts'

const {sin,cos,sqrt,min,max,PI}=Math
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const q=()=>new T.Quaternion()
const up=v(0,1,0),acrossFoot=v(1,0,0),front=v(0,0,1),one=v(1,1,1)
function ramp(a:number,b:number,t:number){
  const s=max(0,min(1,(t-a)/(b-a)))
  return s*s*(3-2*s)
}
type Model=Awaited<ReturnType<typeof loadBearer>>
const channels=[1,2,3,4,5,6,7,8,9,10,18,19,20,21]
function posePlayer(model:Model, root:T.Group, fade:{value:number}){
  const {rig,walk,stand,takes,g}=model
  const bones=rig.bones.map(def=>{const b=new T.Bone(); b.name=def.name; return b})
  const ids=new Map(bones.map((b,i)=>[b.name,i]))
  const id=(name:string)=>ids.get(name)!
  const rest=rig.bones.map(b=>v().fromArray(b.rest))
  const parent=rig.bones.map(b=>b.parent?id(b.parent):0)
  const offset=rest.map((p,i)=>p.clone().sub(rest[parent[i]]))
  const p=rest.map(a=>a.clone()),r=bones.map(q)
  const mesh=new T.SkinnedMesh(g,pigment(fade,false,model.small))
  mesh.bindMode=T.DetachedBindMode
  mesh.bind(new T.Skeleton(bones,rest.map(a=>new T.Matrix4().makeTranslation(-a.x,-a.y,-a.z))),new T.Matrix4())
  mesh.name='legionary'
  mesh.rotation.y=-PI/2
  mesh.layers.enable(1)
  mesh.castShadow=mesh.receiveShadow=true
  mesh.customDepthMaterial=pigment(fade,true)
  mesh.frustumCulled=false
  root.add(mesh)

  const temp=v(),axis=v(),across=v(),local=q(),tempQ=q(),tilt=q()
  const steps=[v(),v()]
  const openArm=[q(),q()]
  // The two takes are stored consecutively. Only the standing one loops.
  function sample(frame:number,base:number,length:number,amount:number){
    const j=Math.floor(frame), a=(base+j)*STRIDE, b=(base+(j+1)%length)*STRIDE
    const t=frame-j
    temp.fromArray(takes,a).lerp(axis.fromArray(takes,b),t)
    p[1].lerp(temp,amount)
    let k=3
    for(let i=0;i<channels.length;i++,k+=4){
      local.fromArray(takes,a+k).slerp(tempQ.fromArray(takes,b+k),t)
      r[channels[i]].slerp(local,amount)
    }
    for(let i=0;i<2;i++,k+=3){
      temp.fromArray(takes,a+k).lerp(axis.fromArray(takes,b+k),t)
      steps[i].lerp(temp,amount)
    }
  }
  function child(k:number){
    p[k].copy(offset[k]).applyQuaternion(r[parent[k]]).add(p[parent[k]])
  }
  // Two spheres meet in a circle. Keep the recorded plane of flexion,
  // and keep the upper limb and the ulna at their measured lengths.
  const along=v(),away=v()
  function reach(a:T.Vector3,b:T.Vector3,joint:T.Vector3,hint:T.Vector3,A:number,B:number){
    along.subVectors(b,a)
    const length=max(.001,along.length()),d=min(A+B-.0006,length)
    along.multiplyScalar(1/length)
    const u=(A*A-B*B+d*d)/(2*d)
    away.copy(hint).addScaledVector(along,-along.dot(hint)).normalize()
    joint.copy(a).addScaledVector(along,u).addScaledVector(away,sqrt(max(0,A*A-u*u)))
    if(d<length)b.copy(a).addScaledVector(along,d)
  }
  function aim(a:number,b:number,base:T.Quaternion){
    temp.copy(offset[b]).normalize().applyQuaternion(base)
    axis.subVectors(p[b],p[a]).normalize()
    r[a].setFromUnitVectors(temp,axis).multiply(base)
  }
  const shaft=v(),lateral=v(),plane=v(),rot=q()
  function limb(side:'L'|'R',s:number,i:number) {
    const thigh=id('thigh'+side),shin=id('shin'+side),foot=id('foot'+side)
    const clav=id('clavicle'+side),arm=id('upperArm'+side),elbow=id('forearm'+side),hand=id('hand'+side)
    const roll=id('roll0'+side),first=id('index0'+side)
    const legA=offset[shin].length(),legB=offset[foot].length(),A=offset[elbow].length(),B=offset[hand].length()
    const grip=rig.grip[side],L=side==='L'
    const open=grip.open.map(a=>q().fromArray(a)),closed=grip.closed.map(a=>q().fromArray(a))
    const relaxed=grip.relaxed.map(a=>q().fromArray(a))
    const height=L?1.55:1.158,y=L?.388:-.004
    // The staff bows a little along both axes. Its world roll is pi.
    const centre=v(-.006*sin(y*1.7),height,.007*sin(y*1.3+.4)-.0027)
    const wrist=v().fromArray(grip.wrist),fist=q().fromArray(grip.hand)
    const bindAxis=offset[hand].clone().normalize()
    const hinge=v().crossVectors(bindAxis,front).normalize()
    const stance=q().setFromAxisAngle(up,L?.365:-.15)
    const hint=v(),palm=q(),lift=q(),posture=q(),target=v(),guide=v()
    function leg(blend:number){
      child(thigh)
      p[foot].copy(steps[i])
      hint.set(.29*(1-blend)+.18*s,0,1)
      reach(p[thigh],p[foot],p[shin],hint,legA,legB)
      posture.setFromAxisAngle(up,.304*(1-blend)+s*.136)
      aim(thigh,shin,posture)
      aim(shin,foot,posture)
      r[foot].copy(posture).slerp(stance,blend)
      const lift=Math.max(0,p[foot].y-.082)
      const sweep=(p[thigh].z-p[foot].z)*2.84
      r[foot].multiply(local.setFromAxisAngle(acrossFoot,min(.48,lift*3.45)*Math.tanh(sweep*2)))
      child(foot+1);r[foot+1].copy(r[foot])
    }
    function take(k:number,load:number,bow:number,release:boolean){
      const touch=ramp(.04,.86,k), curl=ramp(.54,1,k)
      child(clav)
      // Elevation and forward swing at the clavicle precede the reach.
      const raise=(L?.031:.002)*touch
      r[clav].premultiply(local.setFromAxisAngle(up,-s*touch*(.285+.064*load)))
      child(arm)
      p[arm].y+=raise-.008*load
      child(elbow);child(hand)
      openArm[i].copy(r[arm])
      // Turn an approaching thumb around the outside of the binding,
      // then oppose the fingers after the palm is almost home.
      const swing=sin(PI*touch)
      const turn=lift.setFromAxisAngle(up,-.047*s*load)
      shaft.copy(centre).applyQuaternion(tilt)
      target.copy(wrist).applyQuaternion(turn).applyQuaternion(tilt).add(shaft)
      target.y-=bow*.35
      // Pass the upper palm around the captain's knuckles. On release
      // the shaft is free and the arm can fall out to the side.
      const around=L && !release
      target.x+=s*((around ? .076 : .106)*swing+(L?.036:.026)*(1-curl))
      target.y+=(L?.205:.115)*swing
      target.z+=(around ? -.024 : .028)*swing+(L?.028:.015)*(1-curl)
      p[hand].lerp(target,touch)
      palm.copy(tilt).multiply(turn).multiply(fist)
      r[hand].slerp(palm,ramp(.02,.75,k))
      hint.subVectors(p[elbow],p[arm]).normalize()
      guide.set(s*(L?.79-.16*load:.73+.13*load),-1,-.48)
      // A freely hanging arm already has its elbow in the take.
      hint.lerp(guide,ramp(0,.56,k))
      reach(p[arm],p[hand],p[elbow],hint,A,B)
      axis.subVectors(p[elbow],p[arm]).normalize()
      lateral.subVectors(p[hand],p[elbow]).normalize()
      plane.crossVectors(axis,lateral).normalize()
      rot.setFromUnitVectors(bindAxis,axis)
      across.copy(hinge).applyQuaternion(rot)
      posture.setFromUnitVectors(across,plane).multiply(rot)
      r[arm].copy(openArm[i]).slerp(posture,ramp(0,.38,k))
      aim(arm,elbow,posture.copy(r[arm]))
      r[elbow].setFromUnitVectors(axis,lateral).multiply(r[arm])
      // Pronation is spread along the radius. The wrist flexion stays
      // in the carpus and the hand remains in the frame of the wood.
      temp.copy(bindAxis).applyQuaternion(r[hand])
      posture.setFromUnitVectors(temp,lateral).multiply(r[hand])
      r[hand].slerp(posture,.76*(1-ramp(.48,.745,k)))
      for(let j=0;j<5;j++){
        child(roll+j)
        r[roll+j].copy(r[elbow]).slerp(posture,(j+.5)/5)
      }
      const slack=1-ramp(release?.08:0,.54,k)
      for(let j=0;j<15;j++){
        const digit=Math.floor(j/3),joint=j%3
        const start=(digit===4?(L?.766:.72):.664+.019*(3-digit))+.038*joint
        const amount=ramp(start,min(1,start+.24),k)
        // Resting fingers keep their natural stagger. Flatten them
        // during the approach and let them fall slack on the way out.
        child(first+j)
        r[first+j].copy(open[j]).slerp(closed[j],amount).slerp(relaxed[j],slack).premultiply(r[parent[first+j]])
      }
      for(let j=hand+1;j<=hand+3;j++){child(j);r[j].copy(r[hand])}
    }
    return {leg,take}
  }
  const left=limb('L',1,0),right=limb('R',-1,1)
  const e=new T.Euler(0,0,0,'YXZ')
  // Once the pole is upright the same 160 poses repeat. Solve them
  // during loading so the fight only reads the two neighbouring frames.
  // Store the top three rows of each affine matrix, in column order.
  const stride=bones.length*12
  const planted=new Float32Array(stand*stride)
  const clock={frame:0}
  function hold(){
    const f=Math.floor(clock.frame),t=clock.frame-f
    let a=f*stride,b=((f+1)%stand)*stride
    for(let i=0;i<bones.length;i++){
      const m=bones[i].matrixWorld.elements
      for(let j=0;j<16;j+=4)for(let k=j;k<j+3;k++){
        const x=planted[a++]
        m[k]=x+t*(planted[b++]-x)
      }
    }
  }
  function update(dt:number,off:number,length:number,h1:number,h2:number,bow:number,
                 angle:number,dx:number,dz:number,release:boolean) {
    clock.frame=off>0?0:(clock.frame+60*dt)%stand
    mesh.position.set(-.95*off,-root.position.y,.3*off)
    // Only blend solved transforms for the tiny sway of the settled
    // take. Solve the approach, tilt, release and fall in full.
    if(!off && h1===1 && h2===1 && !bow && !angle){hold();return}
    solve(off,length,h1,h2,bow,angle,dx,dz,release)
  }
  function solve(off:number,length:number,h1:number,h2:number,bow:number,
                  angle:number,dx:number,dz:number,release:boolean) {
    // Invert Post's eased distance. Use its clock even when the film is
    // skipped to the short version, or the frame rate changes.
    const fraction=max(0,min(1,off/length))
    const t=.5+sin(Math.asin(1-2*fraction)/3)
    const start=length>1.5?0:16
    const standMix=ramp(.72,1,t)
    if(standMix<1)sample(start+(walk-1-start)*t,0,walk,1)
    if(standMix>0)sample(clock.frame,walk,stand,standMix)
    axis.set(-dx,0,-dz)
    if(axis.lengthSq()<1e-9)axis.set(-1,0,0)
    tilt.setFromAxisAngle(axis.normalize(),angle)
    const lean=front.dot(temp.copy(up).applyQuaternion(tilt))
    const catchLoad=ramp(.01,.2,-lean)*ramp(.13,.81,h1)
    const load=.7*ramp(.4,.96,h1)+.3*ramp(.4,.97,h2)
    p[1].y-=.013*load+.027*catchLoad+bow*.33
    p[1].z+=.041*load-.041*catchLoad-.05*bow
    p[1].x-=.068*load+.019*catchLoad
    // Lower the hips just enough for the planted heel, before solving
    // either leg. Both legs must start at the same pelvis.
    for(let i=0;i<2;i++){
      const k=i?25:14
      child(k)
      temp.subVectors(p[k],steps[i])
      const limit=offset[k+1].length()+offset[k+2].length()-.004
      const delta=temp.y-sqrt(max(.01,limit*limit-temp.x*temp.x-temp.z*temp.z))
      // Ease into leg extension to avoid a snap at a straight knee.
      p[1].y-=.5*(delta+sqrt(delta*delta+.0009))
    }
    left.leg(standMix);right.leg(standMix)
    const pitch=.086*standMix+.085*load-.232*catchLoad+.16*bow
    for(let j=2;j<=6;j++) {
      child(j)
      const s=j===2?.39:j===3?.77:1
      const look=j>=5?(j===5?.41:1):0
      e.set(pitch*s+look*(.245*standMix+.13*catchLoad+.18*bow-.097*h2+.162*(1-h1)*standMix),
        -.197*load*s+look*(.118*h2-.212*catchLoad-.246*(1-h1)*standMix),-.065*s*load+.046*look)
      r[j].premultiply(local.setFromEuler(e))
    }
    right.take(h1,catchLoad,bow,release)
    left.take(h2,catchLoad,bow,release)
    for(let i=0;i<bones.length;i++)bones[i].matrixWorld.compose(p[i],r[i],one)
  }
  for(let f=0;f<stand;f++){
    clock.frame=f
    solve(0,1.3,1,1,0,0,1,0,false)
    let a=f*stride
    for(const bone of bones){
      const m=bone.matrixWorld.elements
      for(let j=0;j<16;j+=4)for(let k=j;k<j+3;k++)planted[a++]=m[k]
    }
  }
  clock.frame=0
  return update
}

export function createBearer(stage:Stage) {
  const root=new T.Group()
  root.name='standard-bearer'
  root.visible=false
  stage.scene.add(root)
  const fade={value:0}
  let pose:ReturnType<typeof posePlayer>|undefined
  let ox=NaN,oz=0,off=0,length=1.3,yaw=0,h1=0,h2=0,bow=0,lean=0,dx=1,dz=0,release=false
  const phone=stage.quality==='low'||matchMedia('(pointer: coarse)').matches||Math.min(screen.width,screen.height)<700
  function update(dt:number) {
    if(root.visible&&pose)pose(dt,off,length,h1,h2,bow,lean,dx,dz,release)
  }
  root.userData.ready=loadBearer(phone).then(model=>{
    pose=posePlayer(model,root,fade)
    update(0)
  }).catch(e=>console.error('Standard bearer',e))
  return {root,
    place(x:number,z:number,orientation=0) {
      if(!Number.isFinite(ox)){ox=x;oz=z}
      const d=Math.hypot(x-ox,z-oz)/Math.hypot(.95,.3)
      if(d>off)length=d>1.31?1.7:1.3
      off=d
      yaw=orientation;root.position.set(x,0,z);root.rotation.y=yaw
    },
    setPole(angle:number,dirX:number,dirZ:number) {
      lean=angle
      if(angle===0)return
      dx=dirX*cos(yaw)-dirZ*sin(yaw);dz=dirX*sin(yaw)+dirZ*cos(yaw)
    },
    hand1(progress:number){if(progress>h1)release=false;h1=progress},
    hand2(progress:number){if(progress<h2)release=true;h2=progress},
    kneel(progress:number){bow=ramp(0,1,progress)},
    show(k:number){fade.value=min(1,max(0,k));root.visible=k>0},
    update
  }
}
