// Bind space is a closed fist. The wrist can be flexed by the solver
// while the fingers stay on a vertical pole. Turn the palm about the
// grip mark, then apply the clip's opening and independent thumb lift.
import { Bone, Matrix4, Quaternion, Vector3, type Object3D } from 'three'

const r=Math.SQRT1_2
const x=new Vector3(-r,r,0), y=new Vector3(-r,-r,0), z=new Vector3(0,0,1)
const local=(a:number,b:number,c:number)=>new Vector3().addScaledVector(x,a).addScaledVector(y,b).addScaledVector(z,c)
const pivot=local(-.068,.19,0)
const rad=Math.PI/180
const open=(a:number)=>Math.max(0,Math.min(1,a))

export function heldGrip(bones:Bone[],inverses:Matrix4[]){
  const hand=bones[21],a=bones[22].quaternion,b=bones[23].quaternion,th=bones[24].quaternion
  const joints=[pivot,local(0,.2,.052),local(-.046,.254,.052),
    local(.001,.178,-.052),local(-.032,.245,-.052),
    local(-.041,.072,.063),local(-.159,.185,.114)]
  const nodes=joints.map((p,i)=>{
    const bone=new Bone()
    bone.name='handR.grip'+i
    hand.add(bone); bones.push(bone); inverses.push(inverses[21].clone().premultiply(new Matrix4().makeTranslation(-p.x,-p.y,-p.z)))
    return bone
  })
  const dir=new Vector3(),spin=new Quaternion(),turn=new Quaternion(),base=new Quaternion()
  const lastBase=new Quaternion(),lastWrist=new Quaternion(),lastTarget=new Vector3()
  const frame=bones[0].parent,delta=new Vector3(),offset=new Vector3(),target=new Vector3()
  const inverse=new Quaternion(),relative=new Quaternion(),unit=new Quaternion()
  const gravity=new Vector3(),arc=new Quaternion(),drop=new Quaternion()
  let ready=false,planted=0
  function joint(i:number,prev:number,axis:Vector3,theta:number,spread=0,raise=0){
    const node=nodes[i],before=nodes[prev],centre=joints[i]
    spin.setFromAxisAngle(axis,theta)
    if(raise)spin.multiply(turn.setFromAxisAngle(x,raise))
    if(spread)spin.multiply(turn.setFromAxisAngle(y,spread))
    node.quaternion.multiplyQuaternions(before.quaternion,spin)
    node.position.subVectors(centre,joints[prev])
      .applyQuaternion(before.quaternion).add(before.position)
  }
  return ()=>{
    // The visible object under the hand supplies the actual shaft axis.
    // Once planted, the standard is parented to the actor, not the wrist.
    let held
    for(let k=0;k<hand.children.length;k++){
      const o=hand.children[k]
      if(o.visible&&(o.name==='standard'||o.name==='bossSword')){held=o;break}
    }
    const root=nodes[0]
    let u=open((78-2*Math.atan2(a.z,a.w)/rad)/72)
    let v=open((98-2*Math.atan2(b.z,b.w)/rad)/88)
    const lift=open((48-2*Math.atan2((th.x+th.y)*r,th.w)/rad)/42)
    let world
    if(!held&&frame)for(let j=0;j<frame.children.length;j++){
      const obj=frame.children[j]
      if(obj.visible&&obj.name==='standard'){world=obj;break}
    }
    target.copy(pivot)
    if(held){
      dir.set(0,1,0).applyQuaternion(held.quaternion)
      // Only the line matters. A reversed sword still fits the same fist.
      if(dir.z<0)dir.negate()
      base.setFromUnitVectors(z,dir)
    }else if(world){
      // Transform the planted pole into wrist space before traversal.
      // Its distance from the grip mark controls the release.
      relative.identity()
      offset.set(0,0,0)
      for(let o:Object3D|null=hand;o&&o!==frame;o=o.parent){
        relative.premultiply(o.quaternion)
        offset.applyQuaternion(o.quaternion).add(o.position)
      }
      inverse.copy(relative).invert()
      dir.set(0,1,0).applyQuaternion(world.quaternion).applyQuaternion(inverse)
      if(dir.z<0)dir.negate()
      delta.subVectors(world.position,offset).applyQuaternion(inverse).sub(pivot)
      delta.addScaledVector(dir,-delta.dot(dir))
      const distance=delta.length()
      const k=open((.26-distance)/.11),follow=k*k*(3-2*k)
      // The last turn of rope underneath his palm is thicker than
      // the unwrapped shaft. Spread the first two joints to fit it.
      const bind=open((.29-distance)/.16)
      u+=.13*(1-u)*bind
      v+=.17*(1-v)*bind
      base.setFromUnitVectors(z,dir)
      offset.copy(x).applyQuaternion(base)
      const roll=Math.min(.41,Math.max(0,delta.dot(offset)*4.72))*u*follow
      target.addScaledVector(offset,(.0158*follow+.19*Math.sin(roll)))
      base.slerp(unit,1-follow).multiply(turn.setFromAxisAngle(z,-roll))
      // The opening hand clears the shaft knuckles first. Let the
      // fingers fall under gravity once their pads have cleared.
      const letGo=open((distance-.138)/.088)*open((.56-distance)/.21)
      gravity.set(0,-1,0).applyQuaternion(inverse)
      offset.copy(y).applyQuaternion(base)
      arc.setFromUnitVectors(offset,gravity)
      drop.identity().slerp(arc,.78*letGo*letGo*(3-2*letGo))
      base.premultiply(drop)
      target.applyQuaternion(drop)
    }else base.identity()
    // The item can change in one tick. Follow the new handle once per
    // distinct pose, even when it is rendered in several passes.
    if(!ready||!lastBase.equals(base)||!lastWrist.equals(hand.quaternion)||!lastTarget.equals(target)){
      if(ready)root.quaternion.rotateTowards(base,.14)
      else root.quaternion.copy(base)
      if(ready)root.position.add(offset.subVectors(target,root.position).clampLength(0,.021))
      else root.position.copy(target)
      planted=ready?open(planted+(world?.12:-.12)):(world?1:0)
      ready=true
      lastTarget.copy(target)
      lastBase.copy(base)
      lastWrist.copy(hand.quaternion)
    }
    joint(1,0,z,-1.26*u)
    joint(2,1,z,-1.54*v)
    joint(3,0,z,-1.16*u,.112*u)
    joint(4,3,z,-1.41*v)
    // On a planted pole the thumb comes up along the stock before
    // the hand falls. Abducting sideways here hits the hip plate.
    joint(5,0,z,(.46-.19*planted)*lift,(-.65+1.13*planted)*lift,.24*planted*lift)
    joint(6,5,z,(.49-.06*planted)*lift,(-.28+.62*planted)*lift)
  }
}
