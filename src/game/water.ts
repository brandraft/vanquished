// The water he brings up with him: it runs off the brim, the breastplate and the sleeves, closes behind the hand that leaves it, and his breath lies on it.
// One draw call while he rises, nothing afterwards. Drops are written once and flown by the vertex shader.
import * as THREE from 'three';
import type { Actor, Vec3 } from '../core/types.ts';
import { qrot, quat, vec, type F } from '../rig/math.ts';
import { RISE } from '../rig/clips/player/wake.ts';
const UP = vec(0, 1, 0), FACE = vec(0, 0, 1), MAX = 1024, LEVEL = 0.045, G = 9.8;
const VS = /* glsl */`
attribute vec4 aP,aV,aS; varying vec2 vQ; varying vec4 vI; varying vec3 vLit; varying float vZ; varying vec4 vFog;
#include <unk_noise>
#include <unk_fog>
#include <unk_visibility>
uniform float unkTime;
void main(){ float t=unkTime-aP.w, L=aV.w; if(t<0.||t>=L){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float mist=aS.z, k=t/L; vec3 v0=aV.xyz, p, vel; vec2 q=position.xy; vec4 mv; float s;
  if(mist>.5){ float e=(1.-exp(-1.6*t))/1.6; p=aP.xyz+v0*e+vec3(0.,.035*t*t,0.); s=mix(aS.x,aS.y,1.-pow(1.-k,2.)); float a=aS.w*6.3+(aS.w-.5)*t; float c=cos(a), n=sin(a); mv=viewMatrix*vec4(p,1.); mv.xy+=mat2(c,n,-n,c)*q*s; }
  else { p=aP.xyz+v0*t; p.y-=${G / 2}*t*t; vel=v0; vel.y-=${G}*t; vec3 vv=(viewMatrix*vec4(vel,0.)).xyz, c=(viewMatrix*vec4(p,1.)).xyz; float sp=length(vv); vec3 d=sp>.01?vv/sp:vec3(0.,1.,0.), sd=normalize(cross(d,normalize(-c))+vec3(1e-4)); s=max(aS.x,-c.z*.0011); mv=vec4(c+d*q.y*(s+sp*.007)+sd*q.x*s,1.); }
  gl_Position=projectionMatrix*mv; vQ=q; vZ=-mv.z; vI=vec4(mist,k,aS.w,s); vec3 w=p-cameraPosition; float ds=length(w); w/=ds; float sun=max(dot(w,unkSun),0.);
  vLit=unkFogColor(vec3(w.x,.15,w.z))*.85+unkSolar*unkVisibility(p)*(.05+pow(sun,6.)*.5+pow(sun,50.)); vFog=vec4(unkFogColor(w),unkFogAmount(cameraPosition,w,ds)); }`;
const FS = /* glsl */`
varying vec2 vQ; varying vec4 vI; varying vec3 vLit; varying float vZ; varying vec4 vFog; uniform float unkTime;
#include <unk_noise>
#include <unk_fog>
#include <unk_visibility>
#include <unk_depth>
void main(){ float r=length(vQ), a; vec3 c; float dz=unkSceneZ(gl_FragCoord.xy)-vZ; if(dz<=0.) discard;
  if(vI.x>.5){ if(r>1.) discard; vec2 w=vQ*1.2+vI.z*37.; float n=unkN2(w*1.5+vI.y*.7)*.6+unkN2(w*3.4-vI.y)*.4; a=smoothstep(1.,.1,r+(n-.5)*.8)*smoothstep(.25,.7,n+(1.-r)*.3)*smoothstep(0.,.18,vI.y)*pow(1.-vI.y,1.6)*.30*clamp(dz/.12,0.,1.); c=vLit*vec3(.95,.93,.9); }
  else { a=smoothstep(1.,.3,r)*.9*clamp(dz/.02,0.,1.); c=vLit*(.45+1.25*smoothstep(.6,.0,length(vQ-vec2(-.15,.3)))); }
  gl_FragColor=vec4(mix(c,vFog.rgb,vFog.a)*a,a); }`;
/** where water lets go of him: bone, place on it, how much it holds, how deep under that place it still counts as submerged */
interface Edge { bone: string; o: F; hold: number; brim?: number; p: Vec3; v: Vec3; quick: number; slow: number; debt: number; seen: boolean; /** clear of the water, so it can fall back in */ up: boolean; run: number; dx: number; dz: number }
const edge = (bone: string, o: Vec3, hold: number, brim?: number): Edge => ({ bone, o: vec(...o), hold, brim, p: [0, 0, 0], v: [0, 0, 0], quick: hold, slow: hold * 0.7, debt: 0, seen: false, up: false, run: 0, dx: 0, dz: 0 });
export class WakeWater {
  private mesh: THREE.Mesh; private data = new Float32Array(MAX * 12); private ib: THREE.InstancedInterleavedBuffer; private head = 0; private first = -1; private fresh = 0; private until = -1; private seed = 7;
  private edges = [edge('head', [0, 0.045, 0.01], 150, 0.165), edge('head', [0, 0.045, 0.01], 50, -0.165), edge('chest', [0.1, -0.12, 0.17], 90), edge('chest', [-0.1, -0.12, 0.17], 90), edge('hips', [0.09, -0.12, 0.15], 70), edge('hips', [-0.09, -0.12, 0.15], 70),
    edge('forearmR', [0, -0.03, -0.05], 60), edge('forearmL', [0, -0.03, -0.05], 60), edge('handR', [-0.09, -0.09, 0], 80), edge('handL', [0.09, -0.09, 0], 70), edge('shinL', [0, 0, 0.07], 60), edge('shinR', [0, 0, 0.07], 60), edge('thighR', [-0.12, -0.36, -0.05], 60), edge('thighL', [0.12, -0.36, -0.05], 60), edge('footL', [0, -0.07, 0.06], 45), edge('footR', [0, -0.07, 0.06], 45)];
  /** drops on their way down: where and when they land */ private falls = new Float32Array(96 * 3).fill(1e9); private fall = 0;
  private bq = quat(); private w = vec(); private b = { p: vec() as unknown as Vec3, q: this.bq as unknown as [number, number, number, number] }; private t = -1; private breath = 0; private wet: { value: number }[] = []; private dry = 0; private now = 0;
  private drop: (x: number, z: number, power: number, radius: number) => void; private soak: (k: number) => void;
  constructor(fx: THREE.Object3D, drop: (x: number, z: number, power: number, radius: number) => void, soak: (k: number) => void, uniforms: Record<string, THREE.IUniform>) {
    this.drop = drop; this.soak = soak; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = MAX;
    this.ib = new THREE.InstancedInterleavedBuffer(this.data, 12, 1); this.ib.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < MAX; i++) this.data[i * 12 + 3] = -1e6; ['aP', 'aV', 'aS'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.ib, 4, i * 4)));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false; fx.add(this.mesh);
  }
  private r() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }
  begin(body: THREE.Object3D) { this.t = 0; this.breath = 0.5; this.dry = 0; for (const e of this.edges) { e.quick = e.hold; e.slow = e.hold * 0.7; e.debt = 0; e.seen = e.up = false; } if (!this.wet.length) body.traverse(o => { const u = ((o as THREE.Mesh).material as { u?: { uWetLine?: { value: number } } } | undefined)?.u?.uWetLine; if (u && !this.wet.includes(u)) this.wet.push(u); }); for (const u of this.wet) u.value = 2.4; this.soak(1); }
  /** everything stops at once: skipped, or back to the title */
  end() { this.t = -1; this.mesh.visible = false; for (const u of this.wet) u.value = 0.12; this.soak(0); }
  private put(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, mist: number) { if (this.first < 0) this.first = this.head; this.fresh++; const o = this.head * 12, d = this.data; this.head = (this.head + 1) % MAX; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = this.now; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = mist; d[o + 11] = this.r(); this.until = Math.max(this.until, this.now + life); }
  /** something of his falls back into the water: a ring, and what the ring throws up */
  private splash(x: number, z: number, hit: number, vx: number, vz: number) { this.drop(x, z, Math.min(0.95, 0.3 + hit * 0.45), 0.2); const n = Math.min(26, 6 + hit * 16) | 0;
    for (let i = 0; i < n; i++) { const a = this.r() * 6.283, o = 0.25 + this.r() * 0.75, up = (0.5 + this.r() * 1.1) * Math.min(1.3, 0.5 + hit * 0.6), c = Math.cos(a), k = Math.sin(a); this.put(x + c * 0.07, LEVEL, z + k * 0.07, c * o * 0.8 + vx * 0.3, up, k * o * 0.8 + vz * 0.3, 2 * up / G, 0.0024 + this.r() * this.r() * 0.0055, 0, 0); } }
  update(dt: number, time: number, man: Actor) {
    if (this.t < 0 || dt <= 0) return; this.now = time; const T = this.t += dt, b = this.b, w = this.w;
    for (let i = 0; i < this.edges.length; i++) { const e = this.edges[i]; man.bone(e.bone, b); qrot(w, this.bq, e.o); let X = b.p[0] + w[0], Y = b.p[1] + w[1], Z = b.p[2] + w[2];
      if (e.brim) { // the lowest point of the rim; a little water also leaves on the opposite side
        qrot(w, this.bq, UP); const s = e.brim / Math.sqrt(Math.max(1e-4, 1 - w[1] * w[1])); X += w[0] * w[1] * s; Y += (w[1] * w[1] - 1) * s; Z += w[2] * w[1] * s; }
      const k = 1 - Math.exp(-dt * 20); if (e.seen) { e.v[0] += ((X - e.p[0]) / dt - e.v[0]) * k; e.v[1] += ((Y - e.p[1]) / dt - e.v[1]) * k; e.v[2] += ((Z - e.p[2]) / dt - e.v[2]) * k; } else e.v[0] = e.v[1] = e.v[2] = 0; e.p[0] = X; e.p[1] = Y; e.p[2] = Z; e.seen = true;
      const h = Y - LEVEL, sp = Math.sqrt(e.v[0] * e.v[0] + e.v[2] * e.v[2]);
      if (h < 0.05) { if (e.up && e.v[1] < -0.25) this.splash(X, Z, -e.v[1], e.v[0], e.v[2]); e.up = false; if (sp > 0.12) this.drop(X, Z, Math.min(0.5, sp * 0.3), 0.15); e.quick = Math.min(e.hold, e.quick + dt * e.hold * 3); continue; } if (h > 0.09) e.up = true;
      const out = Math.min(1, (h - 0.05) / 0.12), rate = out * (e.quick / 0.45 + e.slow / 4.6); e.quick -= e.quick / 0.45 * dt * out; e.slow -= e.slow / 4.6 * dt * out; e.debt += rate * dt;
      while (e.debt >= 1) { e.debt--; if (--e.run <= 0) { /* water gathers at one place, runs from it, and then from another */ e.run = 2 + this.r() * this.r() * 16 | 0; const a = i * 2.4 + (this.r() * 3 | 0) * 2.1; e.dx = Math.cos(a) * 0.045; e.dz = Math.sin(a) * 0.045; }
        const dx = e.dx + (this.r() - 0.5) * 0.007, dz = e.dz + (this.r() - 0.5) * 0.007, v0 = e.v[1] * 0.6 - this.r() * 0.35, life = (v0 + Math.sqrt(v0 * v0 + 2 * G * h)) / G, ax = e.v[0] * 0.7 + (this.r() - 0.5) * 0.05, az = e.v[2] * 0.7 + (this.r() - 0.5) * 0.05;
        this.put(X + dx, Y, Z + dz, ax, v0, az, life, 0.0016 + this.r() ** 3 * 0.0062, 0, 0); const f = this.fall * 3; this.fall = (this.fall + 1) % 96; this.falls[f] = X + dx + ax * life; this.falls[f + 1] = Z + dz + az * life; this.falls[f + 2] = time + life; } }
    let rings = 0; for (let i = 0; i < 96 && rings < 3; i++) if (this.falls[i * 3 + 2] <= time) { this.drop(this.falls[i * 3], this.falls[i * 3 + 1], 0.15, 0.1); this.falls[i * 3 + 2] = 1e9; rings++; if (this.r() < 0.6) { const up = 0.45 + this.r() * 0.55; this.put(this.falls[i * 3], LEVEL, this.falls[i * 3 + 1], (this.r() - 0.5) * 0.25, up, (this.r() - 0.5) * 0.25, 2 * up / G, 0.0022 + this.r() * 0.0016, 0, 0); } }
    // the fingers close on nothing, and the water notices
    if (T > 0.7 && T - dt <= 0.7 || T > 1 && T - dt <= 1) { man.bone('fingersBR', b); this.drop(b.p[0], b.p[2], 0.4, 0.13); }
    // breath: slow while he lies there, deep when he stops half way
    const pace = T < RISE.dragR ? 1.55 : 1.05; this.breath += dt / pace; if (this.breath >= 1) { this.breath -= 1; if (T < RISE.dragR || T > RISE.restOn && T < RISE.end) { man.bone('head', b); qrot(w, this.bq, FACE); const fx = w[0], fy = w[1], fz = w[2], low = T < RISE.dragR;
      for (let i = 0; i < 5; i++) { const s = 0.16 + this.r() * 0.22; this.put(b.p[0] + fx * 0.15, Math.max(0.09, b.p[1] - 0.02 + fy * 0.15), b.p[2] + fz * 0.15, fx * s + (this.r() - 0.5) * 0.1, low ? 0.03 : fy * s * 0.5, fz * s + (this.r() - 0.5) * 0.1, 1.2 + this.r() * 0.7, 0.035, 0.19 + this.r() * 0.12, 1); } if (low) this.drop(b.p[0] + fx * 0.2, b.p[2] + fz * 0.2, 0.16, 0.16); } }
    // the shine leaves him from the hat down
    if (T > RISE.footL) { this.dry += dt; const s = Math.min(1, this.dry / 26), y = 2.4 + (0.12 - 2.4) * s; for (const u of this.wet) u.value = y; const c = Math.min(1, this.dry / 9); this.soak(1 - c * c * (3 - 2 * c)); if (s >= 1) this.t = -1; }
    this.mesh.visible = time < this.until;
    if (this.fresh) { this.ib.clearUpdateRanges(); if (this.first + this.fresh > MAX) { this.ib.addUpdateRange(this.first * 12, (MAX - this.first) * 12); this.ib.addUpdateRange(0, Math.min(MAX, this.first + this.fresh - MAX) * 12); } else this.ib.addUpdateRange(this.first * 12, this.fresh * 12); this.ib.needsUpdate = true; this.first = -1; this.fresh = 0; }
  }
}
