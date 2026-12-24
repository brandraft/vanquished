// The burial poses vary by grave. Re-solve the short contact interval in root
// space, including the legs, so a low shield can be reached without a sliding foot.
// Actor.present rewrites the original pose every frame. Combat never uses this pass.
import * as THREE from 'three';
import { PLAYER_SKELETON, WEAPONS, type WeaponId } from '../rig/skeleton.ts';
import { Solver, newExtra } from '../rig/solver.ts';
import { qlerp } from '../rig/math.ts';
import { C, newPose } from '../rig/pose.ts';
import type { RigActor } from '../rig/actor.ts';
import type { Actor } from '../core/types.ts';
import { smooth } from '../game/sim/math.ts';

interface Grip { id: WeaponId; i: number; node: THREE.Object3D }

export function graveReach(player: Actor) {
  const actor = player as RigActor, solver = new Solver(PLAYER_SKELETON);
  const pose = newPose(), extra = newExtra(), origin = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const local = new THREE.Quaternion();
  let reach = 0;
  function solve(arms: Grip[], index: number, t: number) {
    reach = 0;
    if (t < .18 || t >= 1.085 || !actor.pose) return;
    const great = index === 1, shield = index === 0;
    reach = smooth(.18, .585, t) * (1 - smooth(.705, 1.085, t));
    pose.set(actor.pose);
    // Settle into the grips, then draw back from the hips. Keeping the
    // hand targets fixed lets the elbows fold as the shoulders move.
    const sink = smooth(.45,.69,t) - smooth(.69,.88,t);
    pose[C.hips + 1] = (shield ? -.411 : great ? -.025 : -.30) - .018*sink;
    pose[C.hips + 2] = (great ? .022 : .05) + .026*sink;
    pose[C.torso] = (great ? .22 : .08) - .10*sink;
    pose[C.torso + 1] = shield ? .79 : great ? .19 : .66;
    pose[C.torso + 2] = shield ? -.28 : 0;
    pose[C.head + 1] = great ? .06 : .65;
    pose[C.mainRoot] = pose[C.offRoot] = 1;
    pose[C.mainFree] = pose[C.offFree] = pose[C.slide] = pose[C.offSlide] = 0;
    pose[C.attach] = great ? 1 : 0;
    pose[C.curlR] = smooth(.51,.67,t);
    pose[C.curlL] = smooth(.55,.69,t);
    solver.shield = shield;
    solver.offGrip = WEAPONS.greatsword.off;
    origin.set(player.x,player.y,player.z); inv.setFromAxisAngle(up,-player.yaw);
    for (const arm of arms) if (arm.i === index) {
      const off = arm.id === 'shield' || arm.id === 'bladeL';
      arm.node.getWorldPosition(v).sub(origin).applyQuaternion(inv);
      arm.node.getWorldQuaternion(q).premultiply(inv);
      v.toArray(pose, off ? C.off : C.main);
      q.toArray(pose, off ? C.offQ : C.mainQ);
    }
    solver.solve(pose,extra);
    // The cloth reads actor.bone at the end of this fixed step. Share the
    // corrected pin and collision frames until the rig rewrites them next tick.
    const body = actor.solver;
    for (let i=1;i<body.P.length;i++) {
      for (let j=0;j<3;j++) body.P[i][j] += (solver.P[i][j] - body.P[i][j]) * reach;
      qlerp(body.Q[i],body.Q[i],solver.Q[i],reach);
    }
  }
  function present(arms: Grip[], index: number) {
    if (!reach) return;
    const { P, Q, parent, I } = solver;
    player.bones[I.hips].position.lerp(v.fromArray(P[I.hips]),reach);
    for (let i=1;i<player.bones.length;i++) {
      local.fromArray(Q[parent[i]]).invert().multiply(q.fromArray(Q[i]));
      player.bones[i].quaternion.slerp(local,reach);
    }
    // Both props are now parented to their palms. Keep the grip centres
    // there while unwinding the blades from their buried orientations.
    for (const arm of arms) if (arm.i === index) {
      const held = player.weaponObject(arm.id);
      if (!held.visible) continue;
      const left = arm.id === 'shield' || arm.id === 'bladeL', side = left ? 0 : 1;
      local.fromArray(Q[left ? I.handL : I.handR]).invert().multiply(q.fromArray(solver.gripQ[side]));
      held.position.copy(v.fromArray(solver.palm[side]));
      held.quaternion.slerp(local,reach);
    }
  }
  return {solve,present};
}
