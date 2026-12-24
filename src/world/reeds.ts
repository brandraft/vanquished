// The reed, drawn stalk by stalk. A root is eight numbers; the shader grows the clump from them, so no two clumps share a shape. Every part
// knows the distance at which it is lost to the eye and has closed to nothing before the mesh that holds it is exchanged: nothing can pop.
import * as THREE from 'three';
import { rng } from './kit.ts';
import { WATER } from './groundbake.ts';
import { GLSL_BLOW, GLSL_GUST, WINDDIR, windU } from './wind.ts';
import { GLSL_AIR, airU } from './air.ts';
import type { Root } from './field.ts';
import type { View } from './flock.ts';

const Part = { stalk: 0, leaf: 1, plume: 2, skirt: 3, blade: 4 };
const FAR = 1000;
/** the parts of a clump that are still worth drawing at a given level */
function clump(level: 0 | 1 | 2, sedge: boolean, near: number, mid: number): THREE.BufferGeometry {
  const R = rng(sedge ? 77 : 31), P: number[] = [], S: number[] = [], L: number[] = [], I: number[] = []; let n = 0;
  const strip = (part: number, seg: number, r: number[], at: number, a: number, b: number, lost: number) => { if (lost < FAR && (level === 2 || level === 1 && lost < mid)) return;
    for (let k = 0; k <= seg; k++) for (const s of k === seg && part !== Part.stalk ? [0] : [-1, 1]) { P.push(k / seg, s, part); S.push(...r); L.push(at, a, b, lost); }
    for (let k = 0; k < seg; k++) { const v = n + k * 2; if (k === seg - 1 && part !== Part.stalk) I.push(v, v + 1, v + 2); else I.push(v, v + 1, v + 3, v, v + 3, v + 2); } n += seg * 2 + (part === Part.stalk ? 2 : 1); };
  if (sedge) { for (let i = 0; i < 26; i++) { const r = [R(), R(), R(), R()]; strip(Part.blade, [5, 3, 2][level], r, 0, R(), R(), i < 6 ? FAR : i < 13 ? mid : near); } }
  else for (let i = 0; i < 20; i++) { const r = [(i * 0.381966 + 0.05 * R()) % 1, (i + 0.5) / 20, R(), R()], own = i < 7 ? FAR : i < 13 ? mid : near;
    strip(Part.stalk, [6, 3, 2][level], r, 0, R(), R(), own);
    for (let k = 0; k < 6; k++) { const a = R(), b = R(); strip(Part.leaf, [5, 3, 2][level], r, 0.20 + 0.70 * ((k * 2 + (k > 2 ? 1 : 0)) % 6 + 0.6 * a) / 6, a * 0.5 + (k % 2) * 0.5, b, k < 2 ? own : k < 4 ? Math.min(own, mid) : near); }
    for (let k = 0; k < 5; k++) strip(Part.plume, [4, 3, 2][level], r, k / 5, R(), R(), k < 1 ? own : k < 2 ? Math.min(own, mid) : near);
    if (i % 2) strip(Part.skirt, [4, 2, 2][level], r, 0.05 + 0.14 * R(), R(), R(), Math.min(own, mid)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(S), 4)); g.setAttribute('aL', new THREE.BufferAttribute(new Float32Array(L), 4)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(I), 1)); return g;
}

const VS = /* glsl */`
#include <unk_sight>
#include <unk_visibility>
#include <unk_fill>
${GLSL_AIR}${GLSL_GUST}
attribute vec4 aS,aL,iA,iB; uniform float unkTime,uWind,uLens,uGhost; uniform vec4 unkView,unkRippleBox; uniform vec3 unkLight; uniform sampler2D unkRipple; uniform vec2 uLost; uniform vec4 uHost;
${GLSL_BLOW}
centroid varying mediump vec3 vC; centroid varying mediump vec3 vE;
#ifdef FINE
centroid varying vec3 vF;
#endif
vec3 foot; vec2 lean,bend; float tall;
vec3 stalk(float s){ vec2 q=lean*s*s+bend*pow(s,1.7); float k=dot(q,q)/(tall*tall*s*s+1e-4); return foot+vec3(q.x,tall*s*sqrt(max(.04,1.-k)),q.y); }
void main(){
  vec3 o=iA.xyz; float seed=iA.w, dist=distance(cameraPosition,o), D=dist*uLens; float gone=aL.w>=${FAR}.?0.:smoothstep(aL.w*.70,aL.w*.96,D);
  float clear=unkShaft(o,vec3(0.,1.,0.),true)*smoothstep(.35,1.1,dist);
  if(gone>=1.||clear<.02){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec4 r=fract(aS+vec4(0.,0.,seed*11.9,seed*5.37)); float part=position.z, t=position.x; bool sedge=part==4.;
  float an=(r.x+seed)*6.2832, rad=sqrt(r.y)*iB.y; vec2 out_=vec2(cos(an),sin(an)); vec2 p0=o.xz+out_*rad; foot=vec3(p0.x,o.y,p0.y);
  bool snapped=!sedge&&r.z<.17; tall=iB.x*(.66+.44*fract(r.z*5.3))*(1.-.22*r.y); const vec2 WD=vec2(${WINDDIR.x},${WINDDIR.y});
  float herd=.06+.16*fract(seed*9.7); vec2 cd=normalize(WD+(vec2(fract(seed*31.7),fract(seed*17.3))-.5)*1.4); lean=(cd*herd+out_*.10*r.y+(vec2(r.w,fract(r.w*7.7))-.5)*.24)*tall;
  // the wind: how it blows here, and what this stalk makes of it
  float om=mix(7.4,3.4,clamp(tall/3.,0.,1.))*(.82+.36*r.w); vec4 g=gustAt(p0); float q3=r.w*2.; float mine=q3<1.?mix(g.y,g.z,q3):mix(g.z,g.w,q3-1.);
  bend=WD*(mine*.34*uWind+.05)*tall+vec2(-WD.y,WD.x)*sin(unkTime*om+r.w*40.)*(.012+.045*g.r)*tall*uWind;
  if(uBlows>0) bend+=blowAt(p0,om,r.w)*tall*.42;
  vec2 ru=(p0-unkRippleBox.xy)/unkRippleBox.z+.5; if(ru.x>.02&&ru.y>.02&&ru.x<.98&&ru.y<.98){ vec2 gb=textureLod(unkRipple,ru,0.).ba; bend+=gb*tall*.45; } // the air a heavy thing pushes before it
  float cut=mod(iB.z,10.), since=unkTime-iB.w; if(cut>0.) bend*=.35;
  { float m=length(bend), most=tall*.86; bend*=most/max(m,most); }
  vec3 P,T,V=normalize(cameraPosition-foot), side; float w, sc=1., tone=fract(r.z*13.7), hs; vec3 alb;
  if(part==0.){ sc=snapped?mix(.35,.75,r.w):1.; float s=t*sc; P=stalk(s); T=stalk(s+.03)-P; w=.0052*(1.-.45*t); alb=mix(vec3(.155,.112,.055),vec3(.30,.235,.135),tone)*mix(.75,1.,t); hs=s; side=cross(T,V); }
  else if(part==1.||part==3.){ float at=aL.x; if(snapped&&part==1.) at*=.55; vec3 A=stalk(at); float az=(aL.y+r.x)*6.2832; vec2 h=normalize(mix(vec2(cos(az),sin(az)),WD,part==3.?.1:.52+.25*g.r)); float len=(part==3.?.42:.30+.34*aL.z)*(.55+.17*tall); float up=part==3.?-.1:1.15-.4*g.r*uWind; float fl=sin(unkTime*(8.+5.*aL.y)+aL.z*30.)*(.02+.10*g.r)*uWind;
    P=A+vec3(h.x,0.,h.y)*len*t*(.80+.1*t)+vec3(0.,len*(up*t-(part==3.?.75:1.05)*t*t+fl*t*t),0.); T=vec3(h.x,0.,h.y)*(.8+.2*t)+vec3(0.,up-(part==3.?1.5:2.1)*t,0.); w=mix(.0105,.0075,aL.y)*min(1.,.35+3.*t)*(1.-t*t); hs=at;
    alb=mix(vec3(.105,.078,.030),vec3(.265,.200,.098),aL.z)*(part==3.?.62:1.); side=mix(cross(T,V),cross(T,vec3(0.,1.,0.)),.55*(1.-smoothstep(2.,8.,D))); }
  else if(part==2.){ if(snapped){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 A=stalk(.985); float k=aL.x*5.; vec2 h=normalize(WD+(vec2(aL.y,aL.z)-.5)*1.5); float len=(.20+.12*r.w)*(1.-.10*k); float back=.10*k*.3; vec3 up=normalize(stalk(1.)-stalk(.9)); len*=1.25; float nod=.30+.35*fract(r.z*31.7)+.25*g.r; P=A-up*(back*1.4+.05)+up*len*t*(1.-.30*t*nod)+vec3(h.x,-.22*t,h.y)*len*t*t*nod; T=up*(1.-.6*t*nod)+vec3(h.x,-.44*t,h.y)*2.*t*nod; w=(k<.5?.020:.012)*sin(3.1416*pow(t*.94+.05,.55))*mix(.55,1.15,fract(r.z*51.3)); hs=1.; alb=mix(vec3(.150,.112,.074),vec3(.235,.185,.128),tone); side=cross(T,V); }
  else { float az=(aL.y+seed)*6.2832; vec2 h=normalize(vec2(cos(az),sin(az))+WD*.5); float len=tall*(.7+.6*aL.z), up=1.05+.7*r.w; vec2 b=bend*t*t; P=foot+vec3(h.x,0.,h.y)*len*t*(.28+.42*t)+vec3(b.x,len*(up*t-(.55+.45*r.w)*t*t)*.95-dot(b,b)/max(tall,.1)*.5,b.y); T=vec3(h.x,0.,h.y)*(.28+.84*t)+vec3(0.,up-(1.1+.9*r.w)*t,0.); w=.0042*min(1.,.4+3.*t)*(1.-t*t)+.0002; hs=t; alb=mix(vec3(.060,.062,.020),vec3(.200,.150,.062),smoothstep(.35,.9,tone+.4*t)); side=mix(cross(T,V),cross(T,vec3(0.,1.,0.)),.4*(1.-smoothstep(2.,6.,D))); }
  // broken over by the pole: it folds at the wound and lies where the blow sent it
  if(cut>0.){ float hc=cut*(.75+.5*r.w)/tall; if(hc<1.){ float s0=part==0.?t*sc:part==4.?t:hs; if(s0>hc){ vec3 J=stalk(hc); float a=floor(iB.z/10.)/64.*6.2832+(r.w-.5)*1.1; vec2 c=vec2(cos(a),sin(a)); float th=(1.62+.12*r.z)*(1.-pow(1.-clamp(since*(1.5+r.x),0.,1.),2.)); vec3 q=P-J; float u=dot(q.xz,c); vec2 across=q.xz-c*u; float u2=u*cos(th)+q.y*sin(th), v2=q.y*cos(th)-u*sin(th); P=J+vec3(c.x*u2+across.x,v2,c.y*u2+across.y); P.y=max(P.y,max(o.y,${WATER})+.008+.03*r.y); hs*=mix(1.,.25,clamp(since,0.,1.)); side=mix(side,vec3(-c.y,.02,c.x),clamp(since*2.,0.,1.)); } } }
  vec3 dv=P-cameraPosition; float dd=length(dv); dv/=dd; side=normalize(side+vec3(1e-5,0.,0.));
  float px=2.*dd*unkView.y/projectionMatrix[1][1], fat=1.+.85*smoothstep(uLost.x*.5,uLost.x,D)+1.7*smoothstep(uLost.y*.45,uLost.y,D); if(part==2.) fat=1.+(fat-1.)*.42; float real=w*fat, wide=max(real,px*(part==2.?.75:.58)); w=wide*(1.-gone)*clear; P+=side*(position.y*w);
  // light: the low sun through and across it, the dusk from above, and its own shade towards the root
  float shade=mix(.16,1.,smoothstep(.0,.80,hs)), sun=max(dot(dv,unkLight),0.), s4=sun*sun; s4*=s4; float face=.5+.5*dot(normalize(vec3(side.z,.25,-side.x)),unkLight); vec3 gold=unkSolar*unkVisibility(P);
  float wet=1.-smoothstep(.02,.34,P.y-${WATER}+(r.w-.5)*.16); alb*=mix(1.,.34,wet); alb=mix(alb,vec3(.040,.034,.024),wet*.4);
  vec3 lit=alb*(unkIrradiance(vec3(side.z,.25,-side.x))*(.18+.48*shade)+gold*shade*shade*(.20+.30*face+1.9*s4*(part==0.?.5:1.)))*mix(1.,.45,uHost.x);
  float a=1.-airOver(P,dv,dd); vec3 back=unkFogColor(dv); lit*=1.-.35*wet; vC=mix(back,lit,a*min(1.,pow(real/wide,.6))); vE=vec3(position.y,(1.-smoothstep(3.,11.,D))*(part==0.?1.:.55),part);
  #ifdef FINE
  vF=vec3(t,fract(r.x*7.7+aL.y*3.1+aL.x*5.3),1.-smoothstep(uLost.x*.65,uLost.x*.98,D));
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
const FS = /* glsl */`
centroid varying mediump vec3 vC; centroid varying mediump vec3 vE;
#ifdef FINE
centroid varying vec3 vF; // how far along the part, which one it is, how near
float h1(float x){ return fract(sin(x*127.1)*43758.5); } float n1(float x){ float i=floor(x),f=x-i; return mix(h1(i),h1(i+1.),f*f*(3.-2.*f)); }
#endif
void main(){ mediump float e=vE.x; mediump float k=vE.z<.5?1.12-.55*e*e+.18*e:1.12-.42*exp(-e*e*26.)-.16*step(0.,e); gl_FragColor=vec4(vC*mix(1.,k,vE.y),1.);
  #ifdef FINE
  if(vF.z>.01){ float t=vF.x, s=vF.y*91., a=abs(e), m=1.; vec3 c=gl_FragColor.rgb;
    if(vE.z<.5){ float node=abs(fract(t*7.+s)-.5)*2.; m=1.-.45*smoothstep(.90,.98,node)+.16*smoothstep(.80,.90,node)*(1.-smoothstep(.90,.98,node)); m*=.86+.28*n1(t*7.+s+3.); } // a joint every hand, each length of straw its own age
    else if(vE.z>1.5&&vE.z<2.5){ float b=fract(t*15.-a*2.6+s), fr=.30+.70*n1(t*31.+s*(e<0.?1.:1.7)); if(a>mix(1.,fr*(.55+.45*b),vF.z)) discard; m=mix(.66,1.18,b)*(1.-.22*a); } // barbs, not a feather cut from paper
    else { float bad=n1(t*9.+s)*.6+n1(t*37.+e*2.+s)*.4, torn=.52+.62*n1(t*23.+s*(e<0.?1.:2.3)); if(vF.y>.42&&a>mix(1.,torn,vF.z)) discard; m=1.+.20*exp(-e*e*70.)-.07*sin(e*38.)-.52*smoothstep(.56,.74,bad); c=mix(c,vec3(dot(c,vec3(.4)))*vec3(1.02,.98,.92),smoothstep(.35,.95,t+.5*vF.y-.2)*.7); } // it dies from the tip and rots in spots
    gl_FragColor.rgb=mix(gl_FragColor.rgb,c*m,vF.z); }
  #endif
}`;
export function reedMaterial(u: Record<string, { value: any }>, near: number, mid: number) {
  return new THREE.ShaderMaterial({ uniforms: { ...windU, ...airU, ...u, uLens: { value: 1 }, uLost: { value: new THREE.Vector2(near, mid) } }, vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide });
}

const CELL = 6;
export class Reeds {
  readonly meshes: THREE.Mesh[] = []; private data: Float32Array; private cells: { x: number; z: number; a: number; b: number; view: Float32Array }[] = []; private bufs: THREE.InstancedInterleavedBuffer[] = []; private ranges: { start: number; count: number }[]; private count = [0, 0, 0]; private ver = -1; private near: number; private mid: number; private end: number; private mat: THREE.ShaderMaterial;
  /** roots with their eight numbers, sorted into cells. near / mid: metres at which the fine and the middle parts have closed */
  constructor(list: Root[], y: (x: number, z: number) => number, sedge: boolean, near: number, mid: number, end: number, u: Record<string, { value: any }>, detail = false) {
    this.near = near; this.mid = mid; this.end = end; const bins = new Map<number, Root[]>(); for (const r of list) { const k = Math.floor(r.x / CELL) * 4096 + Math.floor(r.z / CELL), b = bins.get(k); b ? b.push(r) : bins.set(k, [r]); }
    const d = this.data = new Float32Array(list.length * 8); let n = 0; for (const b of bins.values()) { const a = n; for (const r of b) d.set([r.x, y(r.x, r.z) - 0.02, r.z, r.seed, r.h, r.w, 0, 0], n++ * 8); this.cells.push({ x: (Math.floor(b[0].x / CELL) + 0.5) * CELL, z: (Math.floor(b[0].z / CELL) + 0.5) * CELL, a, b: n, view: d.subarray(a * 8, n * 8) }); }
    this.mat = reedMaterial(u, near, mid); const fine = detail ? this.mat.clone() : null; if (fine) { fine.uniforms = this.mat.uniforms; fine.defines = { FINE: 1 }; } this.ranges = [0, 1, 2].map(() => ({ start: 0, count: 0 }));
    for (const level of [0, 1, 2] as const) { const c = clump(level, sedge, near, mid), g = new THREE.InstancedBufferGeometry(); g.index = c.index; for (const k of ['position', 'aS', 'aL']) g.setAttribute(k, c.getAttribute(k)); const cap = level === 0 ? Math.min(n, 420) : level === 1 ? Math.min(n, 1100) : n, ib = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 8), 8, 1); ib.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('iB', new THREE.InterleavedBufferAttribute(ib, 4, 4)); g.instanceCount = 0; this.bufs.push(ib); const m = new THREE.Mesh(g, level === 0 && fine ? fine : this.mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = (sedge ? 'sedge' : 'reed') + level; this.meshes.push(m); }
  }
  get tris() { let t = 0; this.meshes.forEach((m, i) => { t += this.count[i] * m.geometry.index!.count / 3; }); return t; }
  update(v: View, lens: number) {
    this.mat.uniforms.uLens.value = lens; if (v.ver === this.ver) return; this.ver = v.ver; const c = this.count; c[0] = c[1] = c[2] = 0;
    for (let i = 0; i < this.cells.length; i++) { const q = this.cells[i], dx = q.x - v.x, dz = q.z - v.z, d = (Math.sqrt(dx * dx + dz * dz) - CELL * 0.71 - 1.6) * lens; if (d > this.end || !v.sees(q.x, q.z, CELL * 0.71 + 1.5)) continue;
      let l = d < this.near ? 0 : d < this.mid ? 1 : 2; const n = q.b - q.a; while (l < 2 && (c[l] + n) * 8 > this.bufs[l].array.length) l++; if ((c[l] + n) * 8 > this.bufs[l].array.length) continue; (this.bufs[l].array as Float32Array).set(q.view, c[l] * 8); c[l] += n; }
    for (let l = 0; l < 3; l++) { const m = this.meshes[l]; m.visible = c[l] > 0; (m.geometry as THREE.InstancedBufferGeometry).instanceCount = c[l]; if (!c[l]) continue; const b = this.bufs[l], r = this.ranges[l]; r.count = c[l] * 8; b.updateRanges.length = 0; b.updateRanges.push(r); b.needsUpdate = true; }
  }
  /** the pole went through here: everything between a and b within r of its line, h metres over the mud. dir = compass angle it was thrown to. Returns how many */
  mow(ax: number, az: number, bx: number, bz: number, r: number, h: number, dir: number, time: number) {
    const lx = bx - ax, lz = bz - az, l2 = lx * lx + lz * lz + 1e-6, cx = (ax + bx) / 2, cz = (az + bz) / 2, reach = Math.sqrt(l2) / 2 + r + CELL * 0.71 + 0.6, d = this.data; let n = 0;
    for (let i = 0; i < this.cells.length; i++) { const q = this.cells[i]; if ((q.x - cx) ** 2 + (q.z - cz) ** 2 > reach * reach) continue;
      for (let k = q.a; k < q.b; k++) { const o = k * 8, x = d[o] - ax, z = d[o + 2] - az, t = Math.max(0, Math.min(1, (x * lx + z * lz) / l2)), e = Math.hypot(x - lx * t, z - lz * t); if (e > r + d[o + 5] * 0.6) continue; const was = d[o + 6] % 10; if (was > 0 && was <= h + 0.05 || d[o + 4] < h) continue; d[o + 6] = Math.max(0.06, h) + 10 * (Math.floor((dir / 6.2832 % 1 + 1) % 1 * 64) % 64); if (!was) d[o + 7] = time; n++; } }
    if (n) this.ver = -1; return n;
  }
  /** a new spring */
  regrow() { const d = this.data; for (let i = 6; i < d.length; i += 8) d[i] = d[i + 1] = 0; this.ver = -1; }
}
