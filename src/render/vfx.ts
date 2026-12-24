// Effects. Particles are written once when they spawn and then flown entirely by the vertex shader, so the per-frame CPU cost is close to zero.
// Draw calls: particles 1, torn water 1, shock rings 1, ghost spears 1, weapons in motion 1.
// What a weapon or a foot does to the marsh is read from where it really is, every drawn frame, not from the script of the move.
import * as THREE from 'three';
import type { Cue, Stage, Vec3, Vfx } from '../core/types.ts';
import { PLAYER_SKELETON, WEAPONS, type WeaponId } from '../rig/skeleton.ts';
import { GBOX, groundH, groundU } from '../world/groundbake.ts';
import { FEET } from './model.ts';
import { Smear, type Arm } from './smear.ts';
import { Bore } from './bore.ts';
import { Drift } from './drift.ts';
import { BLEED, CROWNS, CROWNS2, GRAIN, HEAVE, SKIRT, Torn, WAKE, grain } from './torn.ts';
import type { StageX } from './stage.ts';

const MAX = 3072, SPEARS = 96, POOL = 0.045;
// sprite kinds
const MIST = 0, DROP = 1, CROWN = 2, MUD = 3, BLOOD = 4, MOTE = 5, EMBER = 6, SPARK = 7, FLASH = 8, FLATRING = 9, GLOWDISC = 10, SHAFT = 11, BLOODDROP = 12, SPLINTER = 13, RAG = 14;

const COMMON = /* glsl */`
#include <unk_noise>
#include <unk_fog>
#include <unk_visibility>
uniform float unkTime;`;
const PV = /* glsl */`
attribute vec4 aP,aV,aS,aC,aM; varying vec2 vQ; varying vec4 vC; varying vec4 vI; varying vec3 vLit; varying float vZ; varying vec4 vFog;
${COMMON}
void main(){
  float t=unkTime-aP.w, life=aV.w; float k=t/life; if(t<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  int kind=int(aM.x+.5); float dr=max(aM.z,.001), e=(1.-exp(-dr*t))/dr; vec3 v0=aV.xyz; vec3 p=aP.xyz+v0*e; p.y-=aM.y*.5*t*t; vec3 vel=v0*exp(-dr*t); vel.y-=aM.y*t;
  float seed=aM.w; float gone=1., thin=1.;
  if(kind==${SPARK}||kind==${MUD}||kind==${DROP}||kind==${BLOODDROP}||kind==${SPLINTER}){ // one bounce off the ground, drops simply end
    float g=max(aM.y,.01), h=max(aP.y-.03,.0), tl=(v0.y+sqrt(max(v0.y*v0.y+2.*g*h,0.)))/g;
    if(t>tl){ if(kind==${SPARK}){ float tb=t-tl, vy=(g*tl-v0.y)*.38; vec3 q=aP.xyz+v0*((1.-exp(-dr*tl))/dr); vel=vec3(v0.xz*.45,0.).xzy; p=q+vel*tb; vel.y=vy-g*tb; p.y=max(.03+vy*tb-.5*g*tb*tb,.03); } else gone=0.; } }
  if(kind==${MOTE}||kind==${EMBER}){ float a=seed*50.; vec3 c=vec3(sin(t*1.1+a)+sin(t*2.3+a*1.7)*.5,sin(t*1.7+a*2.1)*.4,cos(t*1.3+a*.7)+sin(t*2.9+a)*.4); p+=c*(kind==${EMBER}?.10:.14)*min(t,2.5); }
  if(gone<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float s=mix(aS.x,aS.y,kind==${FLATRING}||kind==${CROWN}||kind==${MIST}||kind==${BLOOD}?1.-pow(1.-k,2.6):k); vec4 mv; vec2 q=position.xy; vQ=q;
  if(kind==${SPARK}||kind==${DROP}||kind==${BLOODDROP}||kind==${MUD}){ vec3 vv=(viewMatrix*vec4(vel,0.)).xyz; vec3 c=(viewMatrix*vec4(p,1.)).xyz; vec3 d=length(vv)>.01?normalize(vv):vec3(0,1,0); vec3 sd=normalize(cross(d,normalize(-c))+vec3(1e-4)); float len=s+length(vv)*(kind==${SPARK}?.0115+.004*seed:kind==${DROP}?.0065:kind==${MUD}?.004:.006); float px=-c.z*.0011; if(kind==${DROP}) thin=min(1.,s/px)*mix(1.,min(1.,4.*s/len),.75)*(.40+1.3*pow(seed,6.)); else if(kind==${MUD}) thin=min(1.,s/px); s=max(s,px); mv=vec4(c+d*q.y*len+sd*q.x*s,1.); }
  else if(kind==${FLATRING}||kind==${GLOWDISC}){ mv=viewMatrix*vec4(p+vec3(q.x*s,.0,q.y*s),1.); }
  else if(kind==${SHAFT}){ vec3 c=(viewMatrix*vec4(p,1.)).xyz, up=(viewMatrix*vec4(0,1,0,0)).xyz; vec3 sd=normalize(cross(up,-c)); mv=vec4(c+up*(q.y*.5+.5)*aS.y+sd*q.x*aS.x,1.); }
  else if(kind==${CROWN}){ vec3 c=(viewMatrix*vec4(p,1.)).xyz, up=(viewMatrix*vec4(0,1,0,0)).xyz; vec3 sd=normalize(cross(up,-c)); float up2=sin(min(k*1.15,1.)*3.14159*.62)/.93; mv=vec4(c+up*(q.y*.5+.42)*aS.z*max(up2,.05)+sd*q.x*s,1.); }
  else { float a=aS.z+aS.w*t; float ca=cos(a),sa=sin(a); mv=viewMatrix*vec4(p,1.); vec2 w=q*s; if(kind==${SPLINTER}) w*=vec2(.045+.04*seed*seed,.35+.65*abs(cos(a*1.7+seed*9.))); else if(kind==${RAG}) w*=vec2(.25+.6*abs(sin(a*1.3+seed*20.)),1.); mv.xy+=mat2(ca,sa,-sa,ca)*w; }
  gl_Position=projectionMatrix*mv; vZ=-mv.z; vC=aC; if(kind==${DROP}||kind==${MUD}||kind==${SPLINTER}) vC.a*=thin*(kind==${SPLINTER}?smoothstep(1.6,4.2,-mv.z):smoothstep(1.2,4.0,-mv.z)); vI=vec4(float(kind),k,seed,s);
  vec3 wd=p-cameraPosition; float ds=length(wd); wd/=ds; float sun=max(dot(wd,unkSun),0.);
  vLit=unkFogColor(vec3(wd.x,.15,wd.z))*.85+unkSolar*unkVisibility(p)*(.05+pow(sun,6.)*.42+pow(sun,50.)*1.0); vFog=vec4(unkFogColor(wd),unkFogAmount(cameraPosition,wd,ds));
}`;
const PF = /* glsl */`
varying vec2 vQ; varying vec4 vC; varying vec4 vI; varying vec3 vLit; varying float vZ; varying vec4 vFog;
${COMMON}
${GRAIN}
#include <unk_depth>
void main(){
  int kind=int(vI.x+.5); float k=vI.y, seed=vI.z, r=length(vQ); vec3 c=vec3(0.); float a=0., add=0.; float soft=kind==${SPARK}||kind==${DROP}||kind==${MUD}||kind==${BLOODDROP}||kind==${SPLINTER}||kind==${RAG}?.03:kind==${FLATRING}||kind==${GLOWDISC}?-.12:min(vI.w*.7,.6);
  float dz=unkSceneZ(gl_FragCoord.xy)-vZ; float sf=soft<0.?step(soft,dz):clamp(dz/soft,0.,1.); if(sf<=0.) discard;
  if(kind==${MIST}||kind==${BLOOD}){ if(r>1.) discard; vec2 w=vQ*1.5+seed*37.; float n=grain(w*1.3+k*.6).r*.55+grain(w*3.1-k*.9).g*.3+grain(w*7.).b*.15; float m=smoothstep(1.,.15,r+(n-.5)*.9); m*=smoothstep(.22,.62,n+(1.-r)*.32); a=m*vC.a*smoothstep(0.,.08,k)*pow(1.-k,1.5); float th=clamp(n*1.4-.2,0.,1.);
    c=kind==${MIST}?vC.rgb*vLit*(.62+.65*th):vC.rgb*(vLit*.45+.03)*(.6+.8*th); }
  else if(kind==${CROWN}){ float x=vQ.x, y=vQ.y*.5+.5; float side=abs(x); float n=unkN2(vec2(x*7.+seed*31.,y*3.-k*2.2)), n2=unkN2(vec2(x*19.+seed*11.,y*8.-k*4.)); float bowl=mix(.35,1.,side); float top=bowl*(.42+.75*n); float col=smoothstep(top,top-.32,y)*smoothstep(1.,.80,side+n2*.18)*smoothstep(-.02,.1,y); float n3=unkN2(vec2(x*46.+seed*5.,y*15.-k*7.)); float holes=smoothstep(.34+k*.45,.62+k*.40,n*.40+n2*.33+n3*.27+.10*(1.-y)); a=col*holes*.8*vC.a*(1.-smoothstep(.45,1.,k)); c=vC.rgb*vLit*(.45+.75*n3+.5*smoothstep(top-.25,top,y)); }
  else if(kind==${DROP}){ float m=smoothstep(1.,.35,r); a=m*vC.a*(1.-smoothstep(.75,1.,k)); c=vC.rgb*vLit*(.75+1.5*smoothstep(.55,.0,length(vQ-vec2(-.2,.35)))); }
  else if(kind==${BLOODDROP}){ a=smoothstep(1.,.5,r)*vC.a; c=vC.rgb*(vLit*.55+.05)*(.7+.9*smoothstep(.6,.0,length(vQ-vec2(-.2,.35)))); }
  else if(kind==${MUD}){ float n=unkN2(vQ*2.2+seed*19.); float m=smoothstep(.78,.62,r+(n-.5)*.75); a=m*vC.a*(1.-smoothstep(.85,1.,k)); c=vC.rgb*(vLit*(1.5+.9*vQ.x)+.02)*(.6+.8*n)+vLit*.10*smoothstep(.62,.9,n)*smoothstep(.7,.2,r); }
  else if(kind==${SPLINTER}){ float n=unkN2(vec2(vQ.x*3.+seed*40.,vQ.y*1.5)); a=smoothstep(1.,.8,abs(vQ.x)+(n-.5)*.5)*smoothstep(1.,.86,abs(vQ.y)+(n-.5)*.4)*vC.a; c=vC.rgb*(vLit*(.7+.5*vQ.x)+.012)*(.6+.8*n); }
  else if(kind==${RAG}){ float n=unkN2(vQ*vec2(2.6,1.7)+seed*40.), n2=unkN2(vQ*vec2(9.,4.)+seed*70.); a=smoothstep(.62,.50,abs(vQ.x)-(n-.5)*.9)*smoothstep(.70,.60,abs(vQ.y)-(n2-.5)*.7)*vC.a*(1.-smoothstep(.8,1.,k)); c=vC.rgb*(min(vLit,vec3(.62))*(1.+.6*vQ.x)+.03)*(.65+.7*n2); }
  else if(kind==${SPARK}){ float m=pow(max(1.-abs(vQ.x),0.),1.6)*smoothstep(1.,.2,abs(vQ.y))*(.55+.45*vQ.y); float heat=1.-k; c=mix(vec3(1.,.28,.05),vec3(1.,.82,.52),heat*heat)*vC.rgb*m*vC.a*pow(heat,1.1); add=1.; }
  else if(kind==${MOTE}||kind==${EMBER}){ float g=exp(-r*r*5.5)*smoothstep(1.,.7,r); float core=exp(-r*r*20.)*1.5; float tw=.62+.38*sin(unkTime*(3.+seed*5.)+seed*90.); if(kind==${EMBER}) tw=.55+.45*unkN2(vec2(unkTime*9.,seed*70.)); c=vC.rgb*(g*.34+core)*vC.a*tw*smoothstep(0.,.10,k)*(1.-smoothstep(.55,1.,k)); add=1.; }
  else if(kind==${FLASH}){ float an=atan(vQ.y,vQ.x); float ray=pow(.5+.5*cos(an*3.+seed*20.),14.)+pow(.5+.5*cos(an*5.+seed*9.),24.)*.7; float w=r*(1.+.20*sin(an*2.+seed*40.)+.17*sin(an*5.-seed*23.)+.12*sin(an*9.+seed*61.)); c=vC.rgb*vC.a*(exp(-w*w*34.)*1.6+exp(-w*5.)*smoothstep(1.,.3,r)*.26+ray*exp(-r*4.5)*smoothstep(1.,.4,r)*1.1)*pow(1.-k,2.2); add=1.; }
  else if(kind==${FLATRING}){ float n=unkN2(vQ*7.+seed*9.); float w=mix(.07,.022,k)*(1.+2.2*(1.-smoothstep(.15,.7,vI.w))); float n2=unkN2(vec2(atan(vQ.y,vQ.x)*mix(14.,40.,k),r*24.)+seed*31.); float m=exp(-pow((r-.9+(n-.5)*.06)/w,2.))*smoothstep(1.,.96,r); float m2=exp(-pow((r-.72+(n-.5)*.08)/(w*.7),2.))*.35; a=(m+m2)*smoothstep(.38,.8,n*.4+n2*.6)*.75*vC.a*pow(1.-k,1.3); c=vC.rgb*vLit*1.1; }
  else if(kind==${GLOWDISC}){
    // Draw after the spectral shafts. A thin absorptive border keeps the
    // gold legible even where a shaft or the reflected sun is brighter.
    float pulse=smoothstep(0.,.10,k)*(1.-smoothstep(.91,1.,k));
    float aa=clamp(fwidth(r),.025,.14), d=abs(r-.78);
    float rim=1.-smoothstep(.038,.038+aa,d);
    float edge=1.-smoothstep(.097,.097+aa,d);
    float n=unkN2(vQ*9.+seed*20.);
    float a=edge*pulse*.73*sf;
    vec3 light=vC.rgb*vC.a*pulse*(.65+.75*k)*(rim*(.8+.55*n)+exp(-r*r*7.)*.44+exp(-r*2.5)*smoothstep(.55,.85,n)*.9);
    gl_FragColor=vec4(light*sf*(1.-vFog.a),a); return;
  }
  else { float y=vQ.y*.5+.5; float w=.16+.5*(1.-y)*(1.-y); float m=exp(-vQ.x*vQ.x/(w*w))*pow(1.-y,1.4)*smoothstep(0.,.03,y+.03); float n=unkN2(vec2(vQ.x*2.+seed*7.,y*5.-unkTime*1.6)); float pulse=smoothstep(0.,.15,k)*(1.-smoothstep(.85,1.,k)); c=vC.rgb*vC.a*m*(.45+.8*n)*pulse; add=1.; }
  float A=kind==${SPARK}?min(1.,length(c)*.9)*sf*.75:a*sf*(1.-add); vec3 rgb=add>.5?c*sf*(1.-vFog.a):mix(c,vFog.rgb,vFog.a)*A; gl_FragColor=vec4(rgb,A);
}`;

const SV = /* glsl */`
#include <unk_sight>
attribute vec4 aG,aH; varying float vSight; varying vec3 vN,vW; varying vec4 vI; ${COMMON}
void main(){ float t=unkTime-aG.w, L=aH.w; if(t<0.||t>L){ gl_Position=vec4(2.,2.,2.,1.); return; } float up=1.-pow(1.-clamp(t/.10,0.,1.),3.); float ov=1.+.05*sin(t*34.)*exp(-t*9.); float sink=smoothstep(.17,L,t);
  vec3 q=position; q.y=q.y-3.4+3.4*up*ov-3.45*sink; vec3 ax=normalize(vec3(aH.x,1.,aH.z)); vec3 X=normalize(cross(ax,vec3(0,0,1))), Z=cross(X,ax); mat3 M=mat3(X,ax,Z); float sh=.012*sin(t*70.+position.y*3.)*exp(-t*8.); vW=vec3(aG.x,0.,aG.z)+M*(q*vec3(aH.y,1.,aH.y)+vec3(sh,0.,0.)); vN=M*normal;
  float keep=unkShaft(aG.xyz,ax,false);
  vSight=unkSightP.w>0.?mix(.025,1.,keep)*smoothstep(.6,2.7,distance(vW,cameraPosition)):1.;
  // Keep the full strike through the eight damaging ticks, then
  // leave the brighter ground marks to the next wave.
  vSight*=1.-.80*smoothstep(.15,.40,t);
  vI=vec4(position.y,t,sink,aG.x*3.+aG.z); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); if(vW.y<-.02) vI.x=-9.; }`;
const SF = /* glsl */`
varying float vSight; varying vec3 vN,vW; varying vec4 vI; ${COMMON}
#include <unk_depth>
void main(){ if(vW.y<.02) discard; float z=-(viewMatrix*vec4(vW,1.)).z; float sf=step(0.,unkSceneZ(gl_FragCoord.xy)-z); if(sf<=0.) discard; vec3 V=normalize(cameraPosition-vW); float nv=abs(dot(normalize(vN),V)); float fr=pow(1.-nv,1.7);
  float n=unkN3(vec3(vW.x*5.+vI.w,vW.y*3.-unkTime*1.8,vW.z*5.)); float dis=smoothstep(vI.z*1.25-.18,vI.z*1.25,n+.02); float burst=exp(-vI.y*7.); float base=exp(-vW.y*1.5);
  vec3 c=vec3(1.,.76,.40)*(fr*1.7+.22+base*.7*n+burst*1.4)*(1.-.8*vI.z)*(.55+.7*n)*dis; c+=vec3(1.,.6,.25)*smoothstep(.12,0.,abs(n-vI.z*1.25))*step(.02,vI.z)*.9; vec3 d=-V; float ds=length(cameraPosition-vW); c*=1.-unkFogAmount(cameraPosition,d,ds); gl_FragColor=vec4(c,.45*dis*(1.-vI.z))*vSight; }`;

export interface VfxX extends Vfx {
  /** continuous fire embers at a point; rate per second, 0 = off */
  embers(x: number, y: number, z: number, rate: number): void;
  /** slow ambient gold motes around the focus, 0..1 (phase 2, ending) */
  motes(amount: number): void;
}

export function createVfx(stage0: Stage): VfxX {
  const stage = stage0 as StageX; const { fx, ripples } = stage; ripples.floor(groundU.uH, GBOX.x0, GBOX.z0, GBOX.w, GBOX.d);
  let seed = 1; const R = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }, S = () => R() * 2 - 1;
  let now = 0;
  // ── particles
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = MAX;
  const D = 20, data = new Float32Array(MAX * D), ib = new THREE.InstancedInterleavedBuffer(data, D, 1); ib.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < MAX; i++) data[i * D + 3] = -1e6;
  ['aP', 'aV', 'aS', 'aC', 'aM'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4)));
  const mk = (v: string, f: string, side: THREE.Side = THREE.DoubleSide) => new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f, transparent: true, depthTest: false, depthWrite: false, side, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, order: number) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; o.matrixAutoUpdate = false; fx.add(o); return o; };
  const pm = add(g, mk(PV, PF), 5); (pm.material as THREE.ShaderMaterial).uniforms.uGrain = { value: grain() }; let head = 0, dirtyA = -1, dirtyN = 0, until = 0;
  /** where the player stands, and how far a place lies between the lens and him, 0..1. What rises there hides the one body that must be read: it rises beside him and behind him, and stays low in front */
  const me = { x: 0, z: 0, ok: false };
  function before(x: number, z: number, reach = 0) {
    if (!me.ok) return 0; const E = stage.camera.position, fx = me.x - E.x, fz = me.z - E.z, D = Math.hypot(fx, fz) || 1, px = x - E.x, pz = z - E.z, along = (px * fx + pz * fz) / (D * D), side = Math.abs(px * fz - pz * fx) / D;
    if (along <= 0 || along > 1.02) return 0; const w = 0.45 + 0.55 * along + reach, q = Math.min(1, Math.max(0, (w + 0.5 - side) / 0.5)), k = Math.min(1, (1.02 - along) / 0.06); return q * k;
  }
  /** spawn: kind, delay, position, velocity, life, size0, size1, rot|height, spin, colour, alpha, gravity, drag */
  function P(kind: number, delay: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, rot: number, spin: number, r: number, gg: number, b: number, a: number, grav: number, drag: number) {
    if (kind === MIST) a *= 1 - 0.88 * before(x + vx * 0.2, z + vz * 0.2, s1 * 0.55); // a puff counts with the size it will have
    if (dirtyA < 0) dirtyA = head; dirtyN++; const o = head * D; head = (head + 1) % MAX; const d = data; until = Math.max(until, now + delay + life);
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now + delay; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = rot; d[o + 11] = spin; d[o + 12] = r; d[o + 13] = gg; d[o + 14] = b; d[o + 15] = a; d[o + 16] = kind; d[o + 17] = grav; d[o + 18] = drag; d[o + 19] = R();
  }
  // ── building blocks
  const sparks = (x: number, y: number, z: number, n: number, sp: number, dx: number, dz: number, size = 0.006) => { for (let i = 0; i < n; i++) { const a = R() * 6.283, e = R() * 0.9 - 0.15, q = sp * (0.25 + R() * R() * 1.1), c = Math.cos(e); P(SPARK, R() * 0.02, x + S() * 0.04, y + S() * 0.04, z + S() * 0.04, (Math.cos(a) * c * 0.75 + dx * 0.8) * q, (Math.sin(e) + 0.35) * q, (Math.sin(a) * c * 0.75 + dz * 0.8) * q, 0.22 + R() * R() * 0.75, size * (0.6 + R() * 0.8), size, 0, 0, 1, 1, 1, 5 + R() * 9, 9.8, 1.6); } };
  const flash = (x: number, y: number, z: number, s: number, a: number) => P(FLASH, 0, x, y, z, 0, 0, 0, 0.07, s, s * 1.25, R() * 6, 0, 1, 0.80, 0.50, a, 0, 0);
  const mist = (x: number, y: number, z: number, n: number, r: number, sp: number, a: number, s0: number, s1: number, life: number, warm = 1, dx = 0, dz = 0) => { for (let i = 0; i < n; i++) { const t = R() * 6.283, q = Math.sqrt(R()); P(MIST, R() * 0.05, x + Math.cos(t) * q * r, y + R() * 0.12, z + Math.sin(t) * q * r, Math.cos(t) * sp * (0.5 + R()) + dx * sp, 0.15 + R() * 0.45, Math.sin(t) * sp * (0.5 + R()) + dz * sp, life * (0.7 + R() * 0.6), s0 * (0.7 + R() * 0.6), s1 * (0.7 + R() * 0.6), R() * 6, S() * 0.5, 0.62 * warm, 0.60, 0.58, a * (0.6 + R() * 0.4), -0.05, 2.2); } };
  const drops = (x: number, z: number, n: number, sp: number, up: number, r: number, dx = 0, dz = 0) => { for (let i = 0; i < n; i++) { const t = R() * 6.283, q = 0.35 + R(); P(DROP, R() * 0.03, x + Math.cos(t) * r, 0.05, z + Math.sin(t) * r, (Math.cos(t) * q + dx) * sp, up * (0.35 + R() * R() * 1.0), (Math.sin(t) * q + dz) * sp, 1.6, 0.007 + R() * 0.012, 0.006, 0, 0, 0.85, 0.85, 0.85, 0.9, 9.8, 0.5); } };
  const mud = (x: number, z: number, n: number, sp: number, up: number, r: number, dx = 0, dz = 0) => { for (let i = 0; i < n; i++) { const t = R() * 6.283, s = 0.007 + R() * R() * R() * 0.040; P(MUD, 0, x + Math.cos(t) * r, 0.04, z + Math.sin(t) * r, (Math.cos(t) * (0.3 + R()) + dx) * sp, up * (0.3 + R()), (Math.sin(t) * (0.3 + R()) + dz) * sp, 1.6, s, s, R() * 6, S() * 9, 0.050, 0.038, 0.027, 1, 9.8, 0.3); } };
  const crown = (x: number, z: number, w: number, h: number, a = 0.75, life = 0.55, delay = 0) => { for (let i = 0; i < 2; i++) P(CROWN, delay + i * 0.03, x + S() * w * 0.1, 0.03, z + S() * w * 0.1, 0, 0, 0, life * (0.9 + R() * 0.25), w * 0.45, w * (0.95 + i * 0.25), h * (1 - i * 0.25), 0, 0.80, 0.80, 0.80, a, 0, 0); };
  const splash = (x: number, z: number, p: number) => pool(x, z, p);
  const bead = () => { const q = R(); return q * q * q; }; // many small, few big: no spray is made of equal drops
  const blood = (x: number, y: number, z: number, p: number, dx: number, dz: number) => { for (let i = 0, n = 3 + p * 4 | 0; i < n; i++) P(BLOOD, R() * 0.03, x + S() * 0.06, y + S() * 0.08, z + S() * 0.06, dx * (0.8 + R() * 1.6) + S() * 0.5, 0.2 + S() * 0.5, dz * (0.8 + R() * 1.6) + S() * 0.5, 0.16 + R() * 0.20, 0.04 + p * 0.02, 0.12 + p * 0.09 + R() * 0.07, R() * 6, S(), 0.085, 0.012, 0.010, 0.24, 1.6, 3.5);
    for (let i = 0, n = 5 + p * 14 | 0; i < n; i++) P(BLOODDROP, 0, x, y, z, dx * (1 + R() * 3) + S() * 1.1, 0.3 + R() * 2.2, dz * (1 + R() * 3) + S() * 1.1, 1.3, 0.0025 + bead() * 0.012, 0.0025, 0, 0, 0.20, 0.012, 0.009, 0.95, 9.8, 0.6); };
  /** what a blade opens is thrown along the cut as one torn sheet, and only then as drops */
  const tear = (x: number, y: number, z: number, p: number, dx: number, dz: number) => { const l = Math.hypot(dx, dz) || 1, c = dx / l, q = dz / l, up = 0.5 + R() * 1.1; torn.cut(BLEED); for (let i = 0; i < 11; i++) { const k = i / 10, v = (0.9 + 6.4 * k * p) * (0.86 + R() * 0.28); torn.lay(BLEED, now, x + c * 0.03 * i, y, z + q * 0.03 * i, c * v - q * 0.35 * k, up * (0.6 + 1.5 * k) - 0.4 * k * k, q * v + c * 0.35 * k, 0.06 + 0.80 * p * Math.sin(k * 3.0 + 0.1) * (0.60 + 0.8 * R()), 2, 0.38 + 0.18 * p); } torn.cut(BLEED); };
  const dust = (x: number, y: number, z: number, n: number, dx: number, dz: number, a = 0.20) => { for (let i = 0; i < n; i++) P(MIST, R() * 0.02, x + S() * 0.12, y + S() * 0.12, z + S() * 0.12, dx * (0.6 + R()) + S() * 0.8, 0.1 + R() * 0.5, dz * (0.6 + R()) + S() * 0.8, 0.5 + R() * 0.5, 0.06, 0.34 + R() * 0.25, R() * 6, S(), 0.44, 0.36, 0.28, a, 0.2, 3.2); };
  const motes = (x: number, y: number, z: number, n: number, r: number, h: number, up: number, spread: number, life: number, a: number, size = 0.036) => { for (let i = 0; i < n; i++) { const t = R() * 6.283, q = Math.sqrt(R()) * r; P(MOTE, R() * spread, x + Math.cos(t) * q, y + R() * h, z + Math.sin(t) * q, S() * 0.12, up * (0.4 + R() * 0.9), S() * 0.12 - 0.06, life * (0.6 + R() * 0.8), size * (0.5 + R() * R() * 1.4), size * 0.6, 0, 0, 1, 0.70, 0.30, a * (0.5 + R()), 0, 0.15); } };
  const impact = (x: number, z: number, p: number) => { // a heavy thing meets wet ground
    crownAt(x, z, 0.40 + p * 0.35, 0.6 + p * 1.5, 1.6 + p * 1.6); crownAt(x, z, 0.75 + p * 0.7, 0.25 + p * 0.5, 2.6 + p * 2.6);
    drops(x, z, 30 + p * 60 | 0, 1.6 + p * 1.9, 3 + p * 3.6, 0.25 + p * 0.3); mud(x, z, 14 + p * 26 | 0, 1.2 + p * 1.8, 2.2 + p * 3.2, 0.2 + p * 0.2); mist(x, 0.1, z, 7 + p * 9 | 0, 0.4 + p * 0.5, 1.6 + p * 1.8, 0.20 + p * 0.10, 0.35, 1.2 + p * 0.9, 1.3 + p * 0.6);
    ripples.drop(x, z, 1.0, 0.45 + p * 0.35); ripples.drop(x, z, 0.35 + p * 0.5, 1.1 + p * 0.9); stir(x, z, 0.55 + p * 0.9, 0.95, 0.35 + p * 0.65, 0, 0, 0.8 + p * 1.6); };
  // ── the wave he stamps out of the pool
  const bore = new Bore(stage.quality === 'low'); stage.scene.add(bore.mesh);
  const shock = (x: number, z: number, r0: number, r1: number, dur: number, h: number) => bore.send(now, x, z, r0, r1, dur, h);
  /** where its front has been the pool stays torn up, and the water runs after it */
  function trailOf() { for (const w of bore.out) { const t = now - w[4]; if (t < 0 || t > w[5] * 1.2) continue; const k = t / w[5], r = w[2] + (w[3] - w[2]) * Math.min(1, k); ripples.ring(w[0], w[1], r, w[6] * (1 - 0.4 * k)); if (k < 1.1) for (let i = 0, n = low ? 7 : 22; i < n; i++) { const a = R() * 6.283, q = R(), s = Math.sin(a), c = Math.cos(a), e = r - 0.1 - R() * 0.25, z = (0.0030 + q * q * q * 0.0115); P(DROP, 0, w[0] + s * e, w[6] * (0.45 + 0.5 * R()), w[1] + c * e, s * (6 + 6 * R()) + S(), 0.6 + 3.4 * R() * R(), c * (6 + 6 * R()) + S(), 0.9, z, z * 0.7, 0, 0, 0.9, 0.9, 0.9, 0.9, 9.8, 1.6); }
      for (let i = 0; i < 3; i++) { const a = R() * 6.283; drift.push(w[0] + Math.sin(a) * r, w[1] + Math.cos(a) * r, 0.9, Math.sin(a) * 1.6, Math.cos(a) * 1.6, 0); } } }
  // ── ghost spears
  const sg = new THREE.InstancedBufferGeometry(); { const l = new THREE.LatheGeometry([[0.0, 0], [0.026, 0], [0.024, 2.45], [0.036, 2.5], [0.03, 2.66], [0.02, 2.72], [0.075, 2.92], [0.05, 3.12], [0, 3.42]].map(p => new THREE.Vector2(p[0], p[1])), 10); const p = l.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 2.7) p.setZ(i, p.getZ(i) * 0.28); l.computeVertexNormals(); sg.setAttribute('position', l.attributes.position); sg.setAttribute('normal', l.attributes.normal); sg.setIndex(l.index); sg.instanceCount = SPEARS; }
  const sG = new THREE.InstancedBufferAttribute(new Float32Array(SPEARS * 4).fill(-1e6), 4), sH = new THREE.InstancedBufferAttribute(new Float32Array(SPEARS * 4), 4); sg.setAttribute('aG', sG); sg.setAttribute('aH', sH); const sm = add(sg, mk(SV, SF, THREE.FrontSide), 3); let sh = 0, sUntil = -1;
  function spear(x: number, z: number, life: number, lean: number) { const i = sh; sh = (sh + 1) % SPEARS; sG.setXYZW(i, x, 0, z, now); sH.setXYZW(i, S() * lean, 0.9 + R() * 0.5, S() * lean, life); sG.needsUpdate = sH.needsUpdate = true; sUntil = Math.max(sUntil, now + life); }
  // ── torn water, and the weapons' own speed
  const low = stage.quality === 'low';
  const torn = new Torn(low, (v, f) => mk(v, f)); { const o = torn.mesh; o.frustumCulled = false; o.renderOrder = 4.5; o.matrixAutoUpdate = false; fx.add(o); }
  const smear = new Smear((v, f) => mk(v, f)); { const o = smear.mesh; o.frustumCulled = false; o.renderOrder = -9; o.matrixAutoUpdate = false; fx.add(o); }
  const wetAt = (x: number, z: number) => { const h = groundH(x, z); return h < POOL - 0.012 ? 1 : h > POOL + 0.022 ? 0 : (POOL + 0.022 - h) / 0.034; };
  const drift = new Drift(low, wetAt, R); stage.scene.add(drift.mesh);
  /** the water is worked here: clay comes up, foam forms, whatever floats goes with it */
  const stir = (x: number, z: number, r: number, clay: number, foam: number, vx: number, vz: number, out: number) => { ripples.stir(x, z, r, clay, foam, vx, vz, out); drift.push(x, z, r, vx * 0.8, vz * 0.8, out * 0.8); };
  // drops that come down again answer the pool: known when they are thrown, so a short list of times and places is enough
  const FALL = 96, fall = new Float32Array(FALL * 4).fill(1e9); let fh = 0;
  const lands = (t: number, x: number, z: number, p: number) => { const o = fh * 4; fall[o] = t; fall[o + 1] = x; fall[o + 2] = z; fall[o + 3] = p; fh = (fh + 1) % FALL; };
  function rain() { for (let i = 0; i < FALL * 4; i += 4) if (fall[i] <= now) { if (now - fall[i] < 0.2) ripples.drop(fall[i + 1], fall[i + 2], fall[i + 3], 0.13 + Math.abs(fall[i + 3]) * 0.22); fall[i] = 1e9; } }
  /** one drop or clod, thrown from the surface. Every few leave a ring where they come down */
  function toss(x: number, z: number, vx: number, vy: number, vz: number, wet: number, big: number) {
    vy *= 1 - 0.60 * before(x, z); const y = 0.05, air = 2 * vy / 9.8;
    if (R() < wet) { const q = R(), s = (0.0024 + q * q * q * q * 0.0105) * big; P(DROP, R() * 0.02, x, y, z, vx, vy, vz, air + 0.1, s, s * 0.8, 0, 0, 0.92, 0.92, 0.92, 0.95, 9.8, 0.45); if (R() < 0.24) { const e = (1 - Math.exp(-0.45 * air)) / 0.45; lands(now + air, x + vx * e, z + vz * e, 0.16 + R() * 0.26); } }
    else if (R() < 0.6) { const s = (0.009 + R() * R() * R() * 0.046) * big; P(MUD, 0, x, y, z, vx * 0.8, vy * 0.8, vz * 0.8, air + 0.4, s, s, R() * 6, S() * 11, 0.082, 0.062, 0.044, 0.9, 9.8, 0.3); }
  }
  const straw = (x: number, y: number, z: number, vx: number, vy: number, vz: number, len: number) => P(SPLINTER, 0, x, y, z, vx, vy, vz, 1.3 + R() * 0.8, len, len, R() * 6, S() * 16, 0.21, 0.165, 0.10, 1, 7.5, 1.5);
  const chips = (x: number, y: number, z: number, n: number, sp: number, dx: number, dz: number, len = 0.05) => { for (let i = 0; i < n; i++) { const a = R() * 6.283, q = sp * (0.3 + R()); P(SPLINTER, 0, x + S() * 0.05, y + S() * 0.05, z + S() * 0.05, (Math.cos(a) * 0.7 + dx) * q, (0.2 + R() * 0.9) * q * 0.7, (Math.sin(a) * 0.7 + dz) * q, 1.2 + R() * 0.8, len * (0.4 + R()), len * 0.6, R() * 6, S() * 22, 0.32, 0.25, 0.16, 1, 9.8, 0.8); } };
  const tip = new Float32Array(24);
  /** water standing up round a point: a foot, a knee, a slab of wood. h = how high the lip is thrown, metres */
  function crownAt(x: number, z: number, r: number, h: number, out: number, dx = 0, dz = 0, life = 0) {
    const wet = wetAt(x, z), n = r < 0.4 ? 9 : 18, lane = r < 0.4 ? CROWNS : CROWNS2, v = Math.sqrt(19.6 * h), ph = R() * 6.283; torn.cut(lane); for (let i = 0; i < n; i++) tip[i] = R();
    for (let i = 0; i <= n; i++) { const a = ph + i / n * 6.2832, c = Math.cos(a), s = Math.sin(a), k = 1 + (i % n ? S() * 0.30 : 0), l = Math.max(0.15, 1 + (c * dx + s * dz) * 0.8); torn.lay(lane, now, x + c * r * k, POOL, z + s * r * k, (c * out + dx * out * 0.5) * l, v * k * (0.35 + 0.65 * l) * (0.30 + 1.25 * tip[i % n] * tip[i % n]), (s * out + dz * out * 0.5) * l, 0.9, 1 - wet, life || v / 4.9 * 0.95 + 0.12); } torn.cut(lane);
  }
  const pool = (x: number, z: number, p: number, dx = 0, dz = 0) => { // a foot comes down, p 0..1 of a giant's
    const wet = wetAt(x, z); crownAt(x, z, 0.09 + p * 0.20, (0.045 + p * 0.52) * (0.35 + 0.65 * wet), 0.6 + p * 1.7, dx * 1.5, dz * 1.5); ripples.drop(x, z, (0.34 + p * 0.75) * wet, 0.18 + p * 0.30); if (wet > 0.1) stir(x, z, 0.22 + p * 0.50, 0.30 + p * 0.65, 0.06 + p * 0.62, dx * 0.5, dz * 0.5, 0.25 + p * 1.3); if (p > 0.3) { ripples.drop(x, z, p * 0.45 * wet, 0.95); if (!low) crownAt(x, z, 0.44 + p * 0.25, (0.05 + p * 0.20) * (0.3 + 0.7 * wet), 2.0 + p * 2.6, dx * 2, dz * 2); // his weight pushes the pool away from under him, low and wide, and it comes back in lumps
      for (let i = 0; i < 7; i++) { const a = R() * 6.283, q = 0.35 + i * 0.20; lands(now + 0.04 + i * 0.075, x + Math.cos(a) * q + dx * q, z + Math.sin(a) * q + dz * q, (i & 1 ? 0.62 : -0.62) * p * 1.5 * wet); } }
    for (let i = 0, n = 5 + p * 26 | 0; i < n; i++) { const a = R() * 6.283, q = (0.4 + R()) * (0.5 + p * 1.5); toss(x + Math.cos(a) * 0.12, z + Math.sin(a) * 0.12, Math.cos(a) * q + dx * q, (0.8 + p * 2.6) * (0.35 + R() * R()), Math.sin(a) * q + dz * q, 0.15 + 0.75 * wet, 0.7 + p * 0.7); } };

  /** the giant's stride ends in the pool. (gx, gz) is how the boot travelled just before: the water it ran into goes on without it, low and wide, most of it forwards */
  function tread(x: number, z: number, p: number, gx: number, gz: number) {
    const wet = wetAt(x, z), g = Math.hypot(gx, gz), fx = gx / (g + 0.01), fz = gz / (g + 0.01), far = Math.min(1, g / 5); if (p < 0.25) return;
    crownAt(x + fx * 0.10, z + fz * 0.10, 0.31, (0.30 + 0.75 * p) * (0.3 + 0.7 * wet), 0.7 + 0.7 * p, fx * far * 0.9, fz * far * 0.9); // steep: a flat sheet seen from above is only lines
    for (let i = 0, n = (low ? 14 : 80) * p | 0; i < n; i++) { const a = R() * 6.283, c = Math.cos(a), s = Math.sin(a), l = Math.max(0.12, 0.55 + 0.75 * far * (c * fx + s * fz)), q = (1.2 + 4.2 * R()) * l * (0.5 + 0.5 * p); toss(x + c * 0.26, z + s * 0.20, c * q, (0.7 + 2.9 * R() * R() + 0.35 * q) * (0.4 + 0.6 * p), s * q, 0.12 + 0.84 * wet, 0.9 + 0.5 * p); }
    mist(x + fx * 0.4, 0.10, z + fz * 0.4, low ? 1 : 3, 0.25, 1.1, 0.16 * p, 0.25, 0.9, 0.7, 1, fx * 0.8, fz * 0.8); if (wet > 0.1) { ripples.drop(x + fx * 0.45, z + fz * 0.45, 0.9 * p * wet, 0.40); stir(x + fx * 0.3, z + fz * 0.3, 0.75, 0.6 * p, 0.7 * p, fx * far * 1.6, fz * far * 1.6, 0.8); }
  }
  interface Blade extends Arm { id: WeaponId; obj: THREE.Object3D; y0: number; y1: number; cloth: boolean; boss: boolean; h: Float32Array; t: Float32Array; n: number; rest: number; wake: number; gx: number; gz: number; hot: number }
  const blades: Blade[] = []; const steel = (o: THREE.Object3D, mark: number) => { const m = (o as THREE.Mesh).material as THREE.Material; if (!(o as THREE.Mesh).isMesh || !m || Array.isArray(m) || m.transparent) return; // opaque as ever, but it leaves its mark in the picture's alpha: that is how the smear knows whose it is
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendSrcAlpha = THREE.ConstantAlphaFactor; m.blendDstAlpha = THREE.ZeroFactor; m.blendAlpha = 0; const had = o.onBeforeRender; o.onBeforeRender = (r, s, c, g, mm, q) => { had.call(o, r, s, c, g, mm, q); m.blendAlpha = r.getRenderTarget() === stage.mirror.target ? 1 : mark; }; };
  const CORE: Partial<Record<WeaponId, [number, number]>> = { standard: [0.034, 1.55], bossSword: [0.085, 0], sword: [0.026, 0], greatsword: [0.046, 0], bladeR: [0.024, 0], bladeL: [0.024, 0] };
  const f3 = () => new Float32Array(3); const seen = new Set<THREE.Object3D>();
  stage.scene.traverse(o => { if (o.name === 'cloth-banner') { o.traverse(c => steel(c, 0)); return; } const w = o.name as WeaponId, c = CORE[w]; if (!c || !o.parent || (o as THREE.Mesh).isMesh || seen.has(o)) return; let top: THREE.Object3D = o; while (top.parent && top.parent !== stage.scene) top = top.parent; if (top.name !== 'player' && top.name !== 'boss') return; seen.add(o); const boss = top.name === 'boss'; o.traverse(c => steel(c, boss ? 0 : 2));
    blades.push({ on: false, core: c[0], reach: low ? 0 : c[1], /* a small picture shows the shaft only: without marks, cloth and coat look alike */ a0: f3(), b0: f3(), a1: f3(), b1: f3(), id: w, obj: o, y0: WEAPONS[w].pommel, y1: WEAPONS[w].tip, cloth: w === 'standard', boss, power: 1, hot: -9, h: new Float32Array(4 * 6), t: new Float32Array(4), n: 0, rest: 0, wake: 0, gx: 0, gz: 0 }); });
  const Y = f3(), Q = f3();
  /** the point at height y of the weapon's own scale, f = 0 the last picture .. 1 this one */
  const on = (b: Blade, y: number, f: number, o: Float32Array) => { const k = (y - b.y0) / (b.y1 - b.y0), h = b.h; for (let i = 0; i < 3; i++) { const p = h[6 + i] + (h[9 + i] - h[6 + i]) * k, q = h[i] + (h[3 + i] - h[i]) * k; o[i] = p + (q - p) * f; } return o; };
  /** a long thing comes down flat: the water leaves to both sides along the whole length of it */
  let due = 1e9, struck = -9;
  function strike(b: Blade, p: number) {
    struck = now; due = 1e9; let y = b.y1; for (let i = 0; i < 12 && y > b.y0; i++) { on(b, y - 0.25, 1, tmpA); if (tmpA[1] > 0.62) break; y -= 0.25; } on(b, y, 1, tmpA); on(b, b.y1, 1, tmpB);
    const L = Math.max(0.5, Math.hypot(tmpB[0] - tmpA[0], tmpB[2] - tmpA[2])), dx = (tmpB[0] - tmpA[0]) / L, dz = (tmpB[2] - tmpA[2]) / L, mx = (tmpA[0] + tmpB[0]) / 2, mz = (tmpA[2] + tmpB[2]) / 2, half = L / 2 + 0.12, wet = wetAt(mx, mz);
    for (let w = 0; w < 2; w++) { const lane = w ? CROWNS : CROWNS2, n = w ? 18 : 26, v = Math.sqrt(19.6 * (w ? 0.5 : 1.5) * p) * (0.75 + 0.25 * wet), out = w ? 4.4 : 2.1, ph = R() * 6.283; torn.cut(lane); for (let i = 0; i < 24; i++) tip[i] = R();
      for (let i = 0; i <= n; i++) { const a = ph + i / n * 6.2832, c = Math.cos(a), s = Math.sin(a), k = 0.62 + 0.75 * tip[i % n % 24], X = mx + dx * c * half - dz * s * 0.16, Z = mz + dz * c * half + dx * s * 0.16, e = c * c * c * 1.6; torn.lay(lane, now, X, POOL, Z, (-dz * s * out + dx * e) * k, v * k * (0.55 + 0.45 * Math.abs(s)), (dx * s * out + dz * e) * k, 1, 1 - wetAt(X, Z), v / 4.9 * 1.4 + 0.10); } torn.cut(lane); }
    for (let i = 0, n = (low ? 48 : 300) * p | 0; i < n; i++) { const c = S() * half, s = R() < 0.5 ? -1 : 1, q = 0.4 + R() * R() * 3.6, X = mx + dx * c, Z = mz + dz * c; toss(X, Z, -dz * s * q + dx * S(), (1.4 + 5.6 * R() * R()) * (1.15 - 0.2 * q), dx * s * q + dz * S(), 0.12 + 0.8 * wetAt(X, Z), 1.2); }
    for (let i = 0; i < (low ? 4 : 7); i++) { const c = S() * half; P(MIST, R() * 0.05, mx + dx * c, 0.15, mz + dz * c, S() * 1.4, 0.9 + R(), S() * 1.4, 0.9 + R() * 0.4, 0.3, 1.2 + R() * 0.6, R() * 6, S(), 0.50, 0.47, 0.44, 0.26, 1.2, 1.8); }
    for (let i = -1; i < 2; i++) ripples.drop(mx + dx * i * half * 0.8, mz + dz * i * half * 0.8, wet, 0.34); ripples.drop(mx, mz, 0.7 * p * wet, 1.7);
    for (let i = -2; i < 3; i++) for (let s = -1; s < 2; s += 2) stir(mx + dx * i * half * 0.45 - dz * s * 0.25, mz + dz * i * half * 0.45 + dx * s * 0.25, 0.55, 0.9 * p, 0.85 * p, -dz * s * 1.5, dx * s * 1.5, 0.5);
  }
  function follow(dt: number) {
    if (now > due) { due = 1e9; for (const b of blades) if (b.boss && b.n > 1) strike(b, 0.8); }
    for (const b of blades) {
      let vis = true; for (let o: THREE.Object3D | null = b.obj; o; o = o.parent) if (!o.visible) { vis = false; break; }
      if (!vis) { b.n = 0; b.on = false; continue; } const m = b.obj.matrixWorld.elements, h = b.h; const ax = m[4] * b.y0 + m[12], ay = m[5] * b.y0 + m[13], az = m[6] * b.y0 + m[14], bx = m[4] * b.y1 + m[12], by = m[5] * b.y1 + m[13], bz = m[6] * b.y1 + m[14];
      const go = b.n ? Math.hypot(bx - h[3], by - h[4], bz - h[5]) : 0; if (go > 3.2 || dt > 0.12) b.n = 0;
      if (b.n && go < 0.004 && b.rest < 4) { b.rest++; continue; } // the world holds its breath on a hit: so does the smear
      b.rest = go < 0.004 ? b.rest : 0; h.copyWithin(6, 0, 18); b.t.copyWithin(1, 0, 3); h[0] = ax; h[1] = ay; h[2] = az; h[3] = bx; h[4] = by; h[5] = bz; b.t[0] = b.n ? b.t[1] + dt : 0; b.n = Math.min(4, b.n + 1); if (b.n < 2) { b.on = false; continue; }
      const SHUTTER = 1 / 64; let i = 1; while (i < b.n - 1 && b.t[0] - b.t[i] < SHUTTER) i++; const t1 = b.t[i], t0 = b.t[i - 1], f = Math.min(1, Math.max(0, (t0 - (b.t[0] - SHUTTER)) / Math.max(1e-4, t0 - t1))); for (let j = 0; j < 3; j++) { b.a0[j] = h[j]; b.b0[j] = h[3 + j]; b.a1[j] = h[(i - 1) * 6 + j] + (h[i * 6 + j] - h[(i - 1) * 6 + j]) * f; b.b1[j] = h[(i - 1) * 6 + 3 + j] + (h[i * 6 + 3 + j] - h[(i - 1) * 6 + 3 + j]) * f; }
      if (b.boss && now - struck > 0.4) { const vy = (h[4] - h[10]) / dt; if (vy < -5 && h[4] < 0.34 && h[10] >= 0.34 && Math.hypot(h[3] - h[9], h[5] - h[11]) < -vy * dt * 1.4) strike(b, Math.min(1, -vy / 16)); }
      b.power = b.boss ? 1 : Math.max(0, 1 - Math.max(0, now - b.hot - 0.03) / 0.07); b.on = go / dt > 5 && b.power > 0; // the player's steel only in a blow: carried, rolled or raised, it is simply where it is
      if (go / dt > 0.6) cutWater(b, dt, go);
      else { b.wake = 0; if (b.boss) { torn.cut(HEAVE); torn.cut(SKIRT); torn.cut(WAKE); } }
    }
  }
  /** what the weapon does to the marsh on its way from the last picture to this one */
  function cutWater(b: Blade, dt: number, go: number) {
    const n = Math.min(5, Math.max(1, Math.ceil(go / 0.24))), giant = b.boss ? 1 : 0.42, yd = b.cloth ? 2.55 : b.y0 + (b.y1 - b.y0) * 0.86; let thrown = false, waked = false, washed = false;
    for (let s = 1; s <= n; s++) { const f = (s - R() * 0.35) / n; on(b, yd, f, Y); on(b, b.y1, f, Q);
      on(b, yd, 1, tmpA); on(b, yd, 0, tmpB); const vx = (tmpA[0] - tmpB[0]) / dt, vy = (tmpA[1] - tmpB[1]) / dt, vz = (tmpA[2] - tmpB[2]) / dt, sp = Math.hypot(vx, vz), all = Math.hypot(sp, vy); if (all < 0.6) continue; const dx = vx / (sp + 0.01), dz = vz / (sp + 0.01), cx = b.obj.matrixWorld.elements[12], cz = b.obj.matrixWorld.elements[14]; let ox = Y[0] - cx, oz = Y[2] - cz; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
      const lowest = Math.min(Y[1], Q[1]) - (b.cloth ? 0.30 : 0.05), near = 1 - Math.min(1, Math.max(0, (lowest - (b.cloth ? 0.10 : 0.0)) / (b.cloth ? 0.95 : 0.14))), fast = Math.min(1, Math.max(0, (sp - 7) / 13)), k = near * near * (3 - 2 * near) * fast;
      // the air it pushes: reeds go over before the wood arrives
      if (b.boss && sp > 9 && Y[1] < 2.6) { const g = Math.min(1.05, sp * 0.030) * (1 - Math.min(1, Math.max(0, (Y[1] - 1.2) / 1.4))); ripples.gust(Y[0], Y[2], dx * g, dz * g); if (s === n) { on(b, yd * 0.62, 1, tmpA); ripples.gust(tmpA[0], tmpA[2], dx * g * 0.7, dz * g * 0.7); } }
      if (k > 0.05) { thrown = true; const wet = wetAt(Y[0], Y[2]), w2 = 0.84 + 0.16 * wet, a = now - dt * (1 - f), j = S() * 0.10, x = Y[0] + (Q[0] - Y[0]) * 0.25 + ox * j, z = Y[2] + (Q[2] - Y[2]) * 0.25 + oz * j, wave = swell += ((R() < 0.4 ? 0.35 : 1.0) + 0.55 * R() - swell) * 0.55;
        torn.lay(HEAVE, a, x, POOL, z, dx * sp * 0.17 + ox * 1.7, (2.3 + 3.7 * k * giant) * w2 * wave * (1 - 0.55 * before(x, z)), dz * sp * 0.17 + oz * 1.7, k, 1 - wet, (0.72 + 0.20 * k) * (low ? 0.58 : 1));
        for (let i = 0, c = (low ? 6 : 34) * k * (0.4 + 0.6 * giant) | 0; i < c; i++) { const q = R(), r = S() * 0.35; toss(x + ox * r, z + oz * r, dx * sp * (0.08 + 0.26 * q) + ox * (1.5 + S() * 2.2), (1.4 + 4.6 * R() * R() + 1.2 * q) * (0.5 + 0.5 * giant), dz * sp * (0.08 + 0.26 * q) + oz * (1.5 + S() * 2.2), 0.12 + 0.86 * wet, 0.8 + 0.5 * giant); }
        if (wet > 0.1) stir(x + S() * 0.15, z + S() * 0.15, 0.34 + 0.22 * giant, 0.55 * k * giant, 0.62 * k * giant, dx * sp * 0.09, dz * sp * 0.09, 0.4);
        ripples.drop(x + S() * 0.2, z + S() * 0.2, (R() < 0.5 ? -0.62 : 0.5) * k * wet, 0.24 + R() * 0.20); if (s === n && (!low || (puff = (puff + 1) % 5) === 0)) P(MIST, 0.02, x, 0.25, z, dx * sp * 0.14 + ox, 1.5 + R(), dz * sp * 0.14 + oz, 0.75 + R() * 0.3, 0.22, (0.95 + R() * 0.5) * (low ? 0.7 : 1), R() * 6, S(), 0.62 - 0.22 * (1 - wet), 0.60 - 0.25 * (1 - wet), 0.58 - 0.28 * (1 - wet), 0.30 * k, 2.4, 1.6); if (R() < 0.22) straw(x, 0.1, z, dx * sp * 0.2 + S(), 1.5 + R() * 3, dz * sp * 0.2 + S(), 0.04 + R() * R() * 0.12); }
      // nearer his hands the shaft runs higher: only its wash reaches the pool
      if (!low && b.cloth && fast > 0.1) { on(b, yd * 0.42, f, tmpA); const k2 = fast * Math.min(1, Math.max(0, (1.75 - tmpA[1]) / 0.9)) * 0.75; if (k2 > 0.05) { washed = true; const wet = wetAt(tmpA[0], tmpA[2]); torn.lay(SKIRT, now - dt * (1 - f), tmpA[0], POOL, tmpA[2], dx * sp * 0.09 + ox * 0.8, (1.2 + 2.2 * k2) * (0.45 + 0.55 * wet) * (0.8 + 0.4 * R()), dz * sp * 0.09 + oz * 0.8, k2 * 0.8, 1 - wet, 0.55); if (s === n) ripples.drop(tmpA[0], tmpA[2], 0.4 * k2 * wet, 0.3); for (let i = 0, c = (low ? 2 : 5) * k2 | 0; i < c; i++) toss(tmpA[0] + S() * 0.3, tmpA[2] + S() * 0.3, dx * sp * 0.2 * R() + S(), 1 + R() * 2.4, dz * sp * 0.2 * R() + S(), 0.1 + 0.88 * wet, 1); } }
      // the end lies in the pool and is dragged: a bow wave on both sides, a furrow behind
      if (Q[1] < 0.16 && all > 0.8) { waked = true; const wet = wetAt(Q[0], Q[2]), p = Math.min(1, all / 9) * giant; torn.lay(WAKE, now, Q[0], POOL, Q[2], -dz * 0.9 + dx * all * 0.12, 0.7 + 1.9 * p, dx * 0.9 + dz * all * 0.12, 0.35 + 0.6 * p, 1 - wet, 0.42); ripples.drop(Q[0], Q[2], (0.22 + 0.55 * p) * wet, 0.17); if (s === n && wet > 0.1) stir(Q[0], Q[2], 0.26, 0.55 * p, 0.35 * p, dx * all * 0.12, dz * all * 0.12, 0.2); for (let i = 0, c = 1 + 7 * p | 0; i < c; i++) { const side = S(); toss(Q[0], Q[2], dx * all * 0.2 - dz * side * 1.8, 0.7 + R() * 2.4 * p, dz * all * 0.2 + dx * side * 1.8, 0.1 + 0.8 * wet, 0.8); } }
    }
    if (!thrown && b.boss) torn.cut(HEAVE); if (!washed && b.boss) torn.cut(SKIRT); if (!waked && b.boss) torn.cut(WAKE);
  }
  let puff = 0, swell = 1; const tmpA = f3(), tmpB = f3();
  // ── feet: they answer where they are
  interface Foot { x: number; y: number; z: number; gx: number; gy: number; gz: number; up: boolean; hot: number; wet: number; ok: boolean; step: number }
  const feet: Foot[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, gx: 0, gy: 0, gz: 0, up: false, hot: 0, wet: 0, ok: false, step: 0 })); let heavy = 0;
  function wade(dt: number) {
    for (let i = 0; i < 4; i++) { const F = FEET[i], f = feet[i]; if (!F) continue; if (!F.mesh.visible || !F.mesh.parent?.visible) { f.ok = false; continue; } const m = F.ankle.matrixWorld.elements, boss = F.r > 0.25, k = boss ? 1.85 : 1, l = F.r * 0.45, d = Math.hypot(m[8], m[10]) || 1, x = m[12] + m[8] / d * l, z = m[14] + m[10] / d * l, y = m[13] - F.rest - F.mesh.parent!.position.y;
      const vx = (x - f.x) / dt, vz = (z - f.z) / dt, vy = (y - f.y) / dt, v = Math.hypot(vx, vz); const jump = !f.ok || v > 40; f.x = x; f.z = z; f.y = y; if (jump) { f.ok = true; f.up = false; f.gx = f.gy = f.gz = 0; continue; } { const q = Math.min(1, dt * 14); f.gx += (vx - f.gx) * q; f.gy += (vy - f.gy) * q; f.gz += (vz - f.gz) * q; } f.hot -= dt; const lift = y / k;
      if (lift > 0.060) { if (!f.up && f.hot <= 0) { f.up = true; const w = wetAt(x, z); for (let j = 0; j < (boss ? 9 : 3); j++) toss(x, z, vx * (0.2 + 0.3 * R()) + S() * 0.4, 0.6 + R() * (boss ? 2 : 1.2), vz * (0.2 + 0.3 * R()) + S() * 0.4, 0.2 + 0.7 * w, 0.8); f.wet = w > 0.3 ? 1 : 0;
        if (w > 0.2) { ripples.drop(x, z, (boss ? -0.42 : -0.20) * w, boss ? 0.30 : 0.17); ripples.drop(x, z, (boss ? 0.36 : 0.14) * w, boss ? 0.62 : 0.34); stir(x, z, boss ? 0.50 : 0.24, boss ? 0.62 : 0.30, boss ? 0.42 : 0.14, vx * 0.2, vz * 0.2, boss ? 0.5 : 0.15); if (boss) crownAt(x, z, 0.24, 0.13 * w, 0.7, vx * 0.35, vz * 0.35); } } // the hole he leaves fills from all sides
        if (f.wet > 0) { f.wet -= dt * 2.1; for (let j = boss ? 3 : 1; j--;) if (R() < f.wet * (boss ? 1 : 0.6)) P(DROP, R() * 0.016, x + S() * F.r * 0.5, y + 0.03 + R() * 0.10 * k, z + S() * F.r * 0.5, vx * 0.7 + S() * 0.15, vy * 0.35 - 0.2, vz * 0.7 + S() * 0.15, 0.7, 0.0045 + R() * R() * 0.010, 0.004, 0, 0, 0.92, 0.92, 0.92, 0.95, 9.8, 0.4); if (R() < f.wet * dt * 16) ripples.drop(x + S() * 0.16, z + S() * 0.16, 0.16, 0.10); } }
      else if (f.up && lift < 0.030) { f.up = false; f.hot = 0.16; if (boss) tread(x, z, Math.min(1, Math.hypot(f.gx, f.gy, f.gz) / 6.5), f.gx, f.gz); const p = Math.min(1, (boss ? 0.42 : 0.07) + Math.min(boss ? 0.5 : 0.22, Math.max(0, -vy) * (boss ? 0.11 : 0.05) + v * 0.02) + heavy); heavy = 0; pool(x, z, p, vx / (v + 1.5) * 0.5, vz / (v + 1.5) * 0.5); if (boss) mist(x, 0.08, z, 1, 0.2, 0.7, 0.10, 0.2, 0.7, 0.8); }
      if (lift < 0.14 && v > 0.35) { f.step += v * dt; if (f.step > (boss ? 0.16 : 0.13)) { f.step = 0; const w = wetAt(x, z), p = Math.min(1, v / 5); if (w > 0.2) { ripples.drop(x, z, (0.12 + 0.35 * p) * (boss ? 1.4 : 0.8), boss ? 0.24 : 0.15); stir(x, z, boss ? 0.36 : 0.22, (0.10 + 0.30 * p) * (boss ? 1.2 : 0.7), (0.03 + 0.20 * p) * (boss ? 1.2 : 0.7), vx * 0.22, vz * 0.22, 0.1); } if (v > 2.2 && w > 0.3) { toss(x, z, vx * 0.35 + S() * 0.6, 0.5 + R() * 1.4, vz * 0.35 + S() * 0.6, 0.95, 0.7); if (boss) toss(x, z, vx * 0.3 + S(), 0.6 + R() * 2, vz * 0.3 + S(), 0.95, 1); } } }
    }
  }
  // ── a knee, a hand: they go down like a foot does, but he is behind them. The water leaves to both sides and away from the lens
  interface Joint { bone: THREE.Object3D; y: number; armed: boolean; low: number }
  let joints: Joint[] | null = null;
  function dip(x: number, z: number, p: number) {
    const E = stage.camera.position, l = Math.hypot(x - E.x, z - E.z) || 1, ax = (x - E.x) / l, az = (z - E.z) / l, wet = wetAt(x, z); if (wet < 0.1) { mud(x, z, 3 + p * 8 | 0, 0.8, 1.2, 0.08, ax * 0.6, az * 0.6); return; }
    crownAt(x + ax * 0.08, z + az * 0.08, 0.12 + 0.10 * p, (0.05 + 0.20 * p) * wet, 0.9 + 1.2 * p, ax * 1.15, az * 1.15); ripples.drop(x, z, 0.5 + 0.4 * p, 0.22 + 0.14 * p); stir(x, z, 0.34 + 0.2 * p, 0.6 * p, 0.55 * p, ax * 0.6, az * 0.6, 0.8);
    for (let i = 0, n = (low ? 14 : 76) * (0.35 + 0.65 * p) | 0; i < n; i++) { const t = R() * 6.283, c = Math.cos(t), s = Math.sin(t), k = 0.5 + 0.5 * (c * ax + s * az), q = (0.5 + 1.9 * R()) * (0.5 + p); toss(x + c * 0.10, z + s * 0.10, c * q, (0.6 + 3.4 * R() * R() + 0.4 * q) * (0.16 + 0.84 * k) * (0.5 + 0.5 * p), s * q, 0.12 + 0.85 * wet, 0.85); }
    P(MIST, 0, x + ax * 0.45, 0.12, z + az * 0.45, ax * 0.8, 0.5, az * 0.8, 0.5, 0.15, 0.55 + 0.3 * p, R() * 6, S(), 0.62, 0.60, 0.58, 0.16 * p * wet, 0.6, 2.4);
  }
  function kneel(dt: number) {
    me.ok = false; let n = 0; me.x = me.z = 0; for (let i = 0; i < 4; i++) if (FEET[i] && FEET[i].r <= 0.25 && feet[i].ok) { me.x += feet[i].x; me.z += feet[i].z; n++; } if (n) { me.x /= n; me.z /= n; me.ok = true; } else return;
    if (!joints) { const sk = (FEET.find(f => f.r <= 0.25)!.mesh as THREE.SkinnedMesh).skeleton; if (!sk) return; joints = ['shinL', 'shinR', 'handL', 'handR'].map(b => ({ bone: sk.bones[PLAYER_SKELETON.bones.findIndex(q => q.name === b)], y: 1, armed: false, low: b[0] === 's' ? 0.165 : 0.21 })); }
    for (const j of joints) { const m = j.bone.matrixWorld.elements, y = m[13], v = (y - j.y) / dt; j.y = y; if (y > j.low + 0.12) j.armed = true; else if (j.armed && y < j.low) { j.armed = false; if (v < -1 && v > -30) dip(m[12], m[14], Math.min(1, 0.25 - v / 5)); } }
  }
  let was = 0;
  fx.userData.before = (r: THREE.WebGLRenderer, comp: THREE.WebGLRenderTarget, cam: THREE.PerspectiveCamera, marked: boolean) => {
    const dt = now - was; was = now; if (dt > 0 && dt < 0.5) { kneel(dt); follow(dt); wade(dt); if (wound.on) bitten(); if (now >= wound.bleeds) { wound.bleeds = 1e9; const { x, y, z, dx, dz, p } = wound; tear(x, y, z, 0.35 + p * 0.25, dx, dz); blood(x, y, z, 0.15 + p * 0.3, dx * 1.5, dz * 1.5); } rain(); trailOf(); } drift.update(dt, stage.focus.x, stage.focus.z, POOL);
    smear.before(r, comp, cam, blades, marked, marked ? 24 : 4, marked ? 5 : 3); flush();
  };
  /** the script says where a weapon is dangerous; its own reflection must keep up on those ticks */
  function trail(id: string, _a: Vec3, _b: Vec3, active: boolean) { bodies = true; if (!active) return; stage.mirror.activeStrike = true; for (const b of blades) if (!b.boss && id.endsWith(b.id)) b.hot = now; }
  let bodies = false;
  /** scenes ask for a ring at a place. Bodies ask too, at their middle: there the feet have already answered */
  const ripple = (x: number, z: number, p: number) => { if (!bodies || !FEET.length) ripples.drop(x, z, p, 0.18); };
  /** the place on a weapon's line nearest to (x, z), if it is near enough to have done it */
  const hitAt = f3(); function touch(x: number, y: number, z: number, boss: boolean, give: number) {
    hitAt[0] = x; hitAt[1] = y; hitAt[2] = z; let best = 1.1; for (const b of blades) { if (b.boss !== boss || b.n < 2) continue; for (let i = 0; i <= 14; i++) { on(b, b.y0 + (b.y1 - b.y0) * i / 14, 1, tmpA); const d = Math.hypot(tmpA[0] - x, tmpA[2] - z); if (d < best) { best = d; const k = Math.min(1, give / Math.max(d, 0.01)); hitAt[0] = x + (tmpA[0] - x) * k; hitAt[2] = z + (tmpA[2] - z) * k; hitAt[1] = Math.min(1.9, Math.max(0.35, tmpA[1])); } } }
  }
  /** his blow on you, read from the picture itself: where the wood meets the body, and which way it was going. First wood on mail, then what it opened; all of it leaves the outline of the body on the far side */
  const wound = { on: false, p: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, bleeds: 1e9, wait: 0 };
  /** The script measured the wood on the skin (only then has its direction a height). The wood strikes the wet coat over that thigh in the same instant, a hand further along the pole: that is the part of the blow the lens can see, where the wood goes in behind his outline. Everything leaves from there the way the wood went: iron on iron, the water out of the cloth, a few rags of it. What it opened shows two pictures later, and is less. */
  function struckAt(x: number, y: number, z: number, dx: number, dy: number, dz: number, p: number) {
    const E = stage.camera.position; let ex = E.x - x, ey = E.y - y, ez = E.z - z; const l = Math.hypot(ex, ey, ez) || 1; ex /= l; ey /= l; ez /= l;
    let near = 0.6, ax = 0, ay = 0, az = 0; for (const b of blades) if (b.boss && b.n > 1) for (let i = 0; i <= 30; i++) { on(b, b.y0 + (b.y1 - b.y0) * i / 30, 1, tmpA); const d = Math.hypot(tmpA[0] - x, tmpA[1] - y, tmpA[2] - z); if (d < near) { near = d; const L = b.y1 - b.y0; ax = (b.h[3] - b.h[0]) / L; ay = (b.h[4] - b.h[1]) / L; az = (b.h[5] - b.h[2]) / L; } }
    // the leg that stands away from the lens is clear of the coat; the other one is under it, and there the wood shows only at the hem's edge
    let lead = 0, sx = 0, sz = 0, ds = 9, n = 0; for (let i = 0; i < 4; i++) if (FEET[i] && FEET[i].r <= 0.25 && feet[i].ok) { const d = Math.hypot(feet[i].x - x, feet[i].z - z), q = -(feet[i].x * ex + feet[i].z * ez); n++; sx += q; if (d < ds) { ds = d; sz = q; } } if (n === 2) lead = Math.min(1, Math.max(0, (2 * sz - sx) / 0.3));
    if (near > 0.20 && wound.wait++ < 3) { wound.on = true; return; } // the picture is a step behind the script: nothing flies before the wood is there
    const k = (0.40 - 0.24 * lead) * (ax * ex + ay * ey + az * ez); x += ax * k + ex * 0.18; y = Math.max(0.2, y + ay * k + ey * 0.18); z += az * k + ez * 0.18;
    flash(x, y, z, 0.21 - 0.05 * lead, 3.0 - 0.6 * lead); sparks(x, y, z, low ? 9 : 16, 4.6, dx, dz, 0.007);
    const s0 = -dz, c0 = dx; torn.cut(CROWNS); for (let i = 0; i <= 10; i++) { const a = (i / 10 - 0.5) * 2, v = (1.6 + 3.2 * R()) * (1.15 - 0.6 * a * a); torn.lay(CROWNS, now, x + s0 * a * 0.05, y - 0.04, z + c0 * a * 0.05, dx * v + s0 * a * 1.5, (0.9 + 1.7 * R()) * (1.1 - 0.5 * a * a) + dy * v, dz * v + c0 * a * 1.5, 0.8, 0.12, 0.34); } torn.cut(CROWNS);
    for (let i = 0, n = low ? 24 : 84; i < n; i++) { const a = R() * 6.283, e = S(), c = Math.sqrt(1 - e * e), q = R(), s = 0.0030 + R() * R() * R() * 0.0105; // half of it bursts round the place and is spent there, so that the place is seen; the other half goes with the wood
      if (i % 2) { const v = 1.6 + 3.8 * q; P(DROP, 0, x, y, z, Math.cos(a) * c * v + dx * 1.4, e * v + 0.6, Math.sin(a) * c * v + dz * 1.4, 0.30 + 0.3 * R(), s, s * 0.8, 0, 0, 1, 1, 1, 0.95, 9.8, 7); }
      else { const v = 1.4 + 7 * q * q, w = 1.4 - 0.7 * q; P(DROP, R() * 0.012, x + S() * 0.05, y + S() * 0.07, z + S() * 0.05, dx * v + S() * w, dy * v + 0.7 + S() * w * 1.1, dz * v + S() * w, 0.9, s, s * 0.8, 0, 0, 0.95, 0.95, 0.95, 0.95, 9.8, 1.5); } }
    for (let i = 0, n = low ? 2 : 4; i < n; i++) { const v = 0.4 + i * 1.1; P(MIST, 0, x + S() * 0.03, y + S() * 0.04, z + S() * 0.03, dx * v + S() * 0.5, 0.25 + S() * 0.5, dz * v + S() * 0.5, 0.28 + R() * 0.2, 0.05, 0.15 + 0.05 * i, R() * 6, S(), 0.72, 0.71, 0.70, 0.34, 1.5, 3.2); }
    for (let i = 0, n = low ? 3 : 6; i < n; i++) { const v = 1.0 + 3.6 * R(), s = 0.020 + R() * R() * 0.045; P(RAG, 0.012 + R() * 0.03, x + S() * 0.10, y + S() * 0.12, z + S() * 0.10, dx * v + S() * 1.1, 0.9 + R() * 1.7, dz * v + S() * 1.1, 0.9 + R() * 0.6, s, s, R() * 6, S() * 15, 0.19, 0.185, 0.18, 1, 5.5, 2.2); }
    wound.x = x; wound.y = y; wound.z = z; wound.dx = dx; wound.dz = dz; wound.p = p; wound.bleeds = now + 0.045;
  }
  function bitten() {
    wound.on = false; if (wound.dy) { struckAt(wound.x, wound.y, wound.z, wound.dx, wound.dy, wound.dz, wound.p); return; } const p = wound.p; let x = wound.x, y = wound.y, z = wound.z, dx = wound.dx, dz = wound.dz, cx = 0, cz = 0, n = 0; for (let i = 0; i < 4; i++) if (FEET[i] && FEET[i].r <= 0.25 && feet[i].ok) { cx += feet[i].x; cz += feet[i].z; n++; }
    if (n) { cx /= n; cz /= n; let best = 1.2; for (const b of blades) if (b.boss && b.n > 1) for (let i = 0; i <= 24; i++) { const k = b.y0 + (b.y1 - b.y0) * i / 24; on(b, k, 1, tmpA); const d = Math.hypot(tmpA[0] - cx, tmpA[2] - cz); if (d >= best) continue; best = d; on(b, k, 0, tmpB); const vx = tmpA[0] - tmpB[0], vz = tmpA[2] - tmpB[2], v = Math.hypot(vx, vz), q = Math.min(1, 0.20 / Math.max(d, 0.01)); x = cx + (tmpA[0] - cx) * q; z = cz + (tmpA[2] - cz) * q; y = Math.min(1.45, Math.max(0.5, tmpA[1])); if (v > 0.05) { dx = wound.dx * 0.3 + vx / v; dz = wound.dz * 0.3 + vz / v; } } const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    // Wood that lands on his far side is hidden by his own back. Then the mark stands where the pole goes in behind his outline, on the side it came from. What it tears off leaves on both sides, most of it on the open one: red over the king's own mail would read as his.
    const E = stage.camera.position, fl = Math.hypot(cx - E.x, cz - E.z) || 1, fx = (cx - E.x) / fl, fz = (cz - E.z) / fl, came = dx * -fz + dz * fx > 0 ? -1 : 1;
    if (n && (x - cx) * fx + (z - cz) * fz > -0.06 && Math.abs((x - cx) * -fz + (z - cz) * fx) < 0.24) { let near = 0.5, ex = 0, ey = 0, ez = 0, king = 0; for (const b of blades) if (b.boss && b.n > 1) for (let i = 0; i <= 40; i++) { on(b, b.y0 + (b.y1 - b.y0) * i / 40, 1, tmpA); const side = ((tmpA[0] - cx) * -fz + (tmpA[2] - cz) * fx) * came - 0.22, d = Math.hypot(tmpA[0] - x, tmpA[2] - z), q = side + 0.6 * Math.abs(tmpA[1] - 1); if (side > 0 && q < near && d < 0.9) { near = q; ex = tmpA[0]; ey = tmpA[1]; ez = tmpA[2]; } }
      if (near < 0.5) { for (let i = 0; i < 4; i++) if (FEET[i] && FEET[i].r > 0.25 && feet[i].ok) king += (feet[i].x - cx) * -fz + (feet[i].z - cz) * fx;
        const far = king * came > 0, ox = cx + fz * came * 0.24 - fx * 0.12, oz = cz - fx * came * 0.24 - fz * 0.12, oy = Math.min(1.15, Math.max(0.75, ey + 0.05)); if (far) tear(ox, oy, oz, 0.8 + p * 0.4, dx - fx * 0.3, dz - fz * 0.3); blood(ox, oy, oz, far ? 0.8 + p * 0.8 : 0.3 + p * 0.4, dx * 1.8, dz * 1.8);
        x = ex + dx * 0.10; y = Math.min(1.45, Math.max(0.35, ey)); z = ez + dz * 0.10; const k = came * 0.75, bx = -fz * k - fx * 0.5, bz = fx * k - fz * 0.5; if (far) { flash(x, y, z, 0.12, 1.5); sparks(x, y, z, 14, 3.2, dx - fx * 0.8, dz - fz * 0.8, 0.006); chips(x, y, z, 8, 3.8, bx, bz, 0.05); blood(x, y, z, 0.2, dx * 0.6 - fx, dz * 0.6 - fz); return; } dx = bx; dz = bz; } }
    flash(x, y, z, 0.12, 1.5); sparks(x, y, z, 18, 4.6, dx, dz, 0.006); dust(x + dx * 0.12, y, z + dz * 0.12, 6, dx * 3.4, dz * 3.4, 0.20); chips(x, y, z, 8, 3.8, dx, dz, 0.05);
    tear(x, y, z, 0.9 + p * 0.4, dx, dz); blood(x + dx * 0.1, y, z + dz * 0.1, 0.6 + p * 0.8, dx * 1.8, dz * 1.8);
  }
  // ── cues
  function cue(c: Cue) {
    let [x, y, z] = c.pos; const placed = c.id === 'bossHitPlayer' && !!c.dir?.[1]; if (!placed && c.id === 'bossHitPlayer' || c.id === 'blockHit' || c.id === 'blockHeavy' || c.id === 'guardBreak') { touch(x, y, z, true, c.id === 'bossHitPlayer' ? 0.06 : 0.10); x = hitAt[0]; y = hitAt[1]; z = hitAt[2]; }
    const p = c.power ?? 0.6, dx = c.dir?.[0] ?? 0, dz = c.dir?.[2] ?? 0, big = c.actor === 'boss';
    switch (c.id) {
      // his foot and yours are read from the bones (wade); the script only says how heavily he meant it
      case 'footPlayer': case 'step': if (!FEET.length && y < 0.3) splash(x, z, 0.05 + p * 0.22); break;
      case 'footBoss': heavy = p * 0.22; break;
      case 'land': case 'knee': splash(x, z, 0.4 + p * 0.5); break;
      case 'roll': splash(x, z, 0.38); mist(x, 0.1, z, 4, 0.25, 0.9, 0.16, 0.2, 0.75, 0.8, 1, dx, dz); break;
      case 'splashS': splash(x, z, 0.35); break;
      case 'bodyfall': impact(x, z, big ? 0.7 : 0.15); break;
      case 'hitFlesh': tear(x, y, z, 0.45 + p * 0.55, dx || S(), dz || S()); blood(x, y, z, 0.2 + p * 0.6, dx || S(), dz || S()); dust(x, y, z, 2, dx, dz, 0.14); break;
      case 'hitArmour': sparks(x, y, z, 18 + p * 30 | 0, 4.5 + p * 4, dx * 0.9, dz * 0.9); flash(x, y, z, 0.10 + p * 0.08, 1.2); tear(x, y, z, p * 0.45, dx || S(), dz || S()); dust(x, y, z, 3 + p * 3 | 0, dx, dz); chips(x, y, z, 2 + p * 4 | 0, 2.4, dx * 0.5, dz * 0.5, 0.03); break;
      case 'bossHitPlayer': wound.on = true; wound.wait = 0; wound.p = p; wound.x = x; wound.y = y; wound.z = z; wound.dx = dx; wound.dy = placed ? c.dir![1] : 0; wound.dz = dz; break; // drawn once the weapon stands where this picture shows it
      case 'blockHit': sparks(x, y, z, 30, 5.5, dx * 0.9, dz * 0.9); flash(x, y, z, 0.14, 1.4); chips(x, y, z, 9, 3.2, dx * 0.8, dz * 0.8, 0.05); dust(x, y, z, 3, dx, dz); break;
      case 'blockHeavy': sparks(x, y, z, 40, 8, dx * 0.9, dz * 0.9, 0.007); sparks(x, y, z, 46, 2.6, dx * 0.4, dz * 0.4, 0.008); flash(x, y, z, 0.30, 2.6); chips(x, y, z, 22, 4.6, dx * 0.9, dz * 0.9, 0.085); dust(x, y, z, 6, dx * 1.6, dz * 1.6, 0.26); pool(x - dx * 0.4, z - dz * 0.4, 0.35, dx, dz); break;
      case 'guardBreak': sparks(x, y, z, 64, 7.5, dx * 0.5, dz * 0.5, 0.007); flash(x, y, z, 0.24, 1.8); chips(x, y, z, 26, 4.8, dx * 0.6, dz * 0.6, 0.09); dust(x, y, z, 6, dx, dz, 0.24); break;
      case 'parryHit': sparks(x, y, z, 96, 9, 0, 0, 0.007); flash(x, y, z, 0.34, 2.4); dust(x, y, z, 3, 0, 0); break;
      case 'crit': case 'stab': case 'tear': tear(x, y, z, 1, dx || S() * 0.6, dz || S() * 0.6); blood(x, y, z, c.id === 'stab' ? 0.9 : 1.6, dx || S() * 0.6, dz || S() * 0.6); sparks(x, y, z, 14, 4.5, 0, 0, 0.005); break;
      case 'staggerHit': sparks(x, y, z, 40, 6, 0, 0); flash(x, y, z, 0.28, 1.8); dust(x, y, z, 6, 0, 0, 0.24); mist(x, 0.1, z, 6, 0.7, 1.4, 0.16, 0.3, 1.3, 1.4); break;
      case 'ropeTear': sparks(x, y, z, 22, 4, 0, 0, 0.005); mist(x, y, z, 3, 0.1, 0.5, 0.2, 0.08, 0.5, 0.8, 0.8); break;
      case 'groundHit': impact(x, z, 0.12); break;
      case 'groundHitL': impact(x, z, 0.35); break;
      case 'slam': if (now - struck > 0.25) due = now + 0.14; break; // the water answers where the wood really comes down
      case 'stomp': impact(x, z, 0.6); break;
      case 'plant': impact(x, z, 0.8); shock(x, z, 0.5, 5, 0.7, 0.32); motes(x, 0.1, z, 60, 2.2, 0.6, 0.8, 1.2, 3, 2.4); break;
      case 'shockwave': { impact(x, z, 0.8); shock(x, z, 1.5, 9.5, 0.6, 0.72); // spray rides on the crest: spawned now, born later
        for (let i = 0; i < (low ? 16 : 40); i++) { const t = i / 46 * 6.283 + R() * 0.1, k = 0.1 + R() * 0.9, r = 1.5 + 8 * k, s = Math.sin(t), q = Math.cos(t); P(MIST, k * 0.6, x + s * r, 0.25, z + q * r, s * 5, 0.5 + R() * 0.5, q * 5, 1.1 + R() * 0.7, 0.35, 1.3 + R() * 0.7, R() * 6, S() * 0.6, 0.66, 0.63, 0.60, 0.15, 0, 2.4); }
        break; }
      case 'swingXL': case 'thrustXL': mist(x + dx * 1.2, 0.08, z + dz * 1.2, 6, 0.9, 1.1, 0.13, 0.35, 1.3, 1.1, 1, dx, dz); break;
      case 'swingL': mist(x, 0.08, z, 3, 0.5, 0.7, 0.09, 0.25, 0.8, 0.8, 1, dx, dz); break;
      case 'bannerSnap': mist(x, 0.1, z, 8, 1.4, 1.8, 0.13, 0.4, 1.5, 1.2); break;
      case 'drag': break; // the furrow follows the real end of the pole
      case 'pull': case 'swordPull': mud(x, z, 34, 1.3, 4.2, 0.15); drops(x, z, 44, 1.2, 4.4, 0.15); crownAt(x, z, 0.28, 0.9, 1.0); mist(x, 0.2, z, 6, 0.3, 0.8, 0.2, 0.2, 0.9, 1.2); ripples.drop(x, z, 1, 0.4); break;
      case 'bossRoar': case 'bossShout': if (c.id === 'bossRoar') { for (let i = 0; i < 26; i++) { const t = i / 26 * 6.283; P(MIST, R() * 0.2, x + Math.cos(t), 0.12, z + Math.sin(t), Math.cos(t) * 6, 0.3, Math.sin(t) * 6, 1.6 + R(), 0.4, 2, R() * 6, S() * 0.4, 0.62, 0.6, 0.58, 0.2, 0, 1.7); } ripples.drop(x, z, 1, 1.2); } break;
      case 'heal': motes(x, y > 0.2 ? y - 0.4 : 0.4, z, 26, 0.32, 0.9, 0.55, 0.35, 1.3, 2.4, 0.026); break;
      case 'kindle': for (let i = 0; i < 90; i++) { const t = R() * 6.283; P(EMBER, R() * 0.5, x + S() * 0.2, Math.max(0.5, y) + R() * 0.2, z + S() * 0.2, Math.cos(t) * 0.7 * R(), 1.2 + R() * 2.6, Math.sin(t) * 0.7 * R(), 1 + R() * 2, 0.011 + R() * 0.014, 0.006, 0, 0, 1, 0.42, 0.10, 4, -0.2, 0.9); } P(FLASH, 0, x, Math.max(0.6, y), z, 0, 0, 0, 0.13, 1.6, 2, R() * 6, 0, 1, 0.80, 0.50, 1.3, 0, 0); break;
      case 'hostCall': motes(x, 0, z, 130, 9, 0.5, 1.5, 1.6, 2.8, 2.6); break;
      case 'choir': case 'phase2': motes(x, 0, z, 150, 13, 1.5, 0.7, 3, 5, 2.0); break;
      case 'motes': { const h = 2.6; for (let i = 0; i < 620; i++) { const k = R(), t = R() * 6.283, r = 0.15 + R() * 0.55, s = 0.016 + R() * R() * 0.028; P(i % 4 ? MOTE : EMBER, k * 3.9, x + Math.cos(t) * r, 0.15 + (0.25 + 0.75 * R()) * h * (0.35 + 0.65 * (1 - k * 0.35)), z + Math.sin(t) * r, S() * 0.25, 0.25 + R() * 0.95, S() * 0.25 - 0.35, 3.2 + R() * 4.2, s * 0.8, s * 0.35, 0, 0, 1, 0.70, 0.32, 0.22 + R() * 0.4, -0.03, 0.12); } for (let i = 0; i < 260; i++) { const k = R(), t = R() * 6.283, r = 0.15 + R() * 0.6; P(MIST, k * 3.6, x + Math.cos(t) * r, 0.3 + (0.25 + 0.75 * R()) * h * (1 - k * 0.3), z + Math.sin(t) * r, S() * 0.3, 0.15 + R() * 0.55, S() * 0.3 - 0.45, 2.6 + R() * 2.6, 0.02 + R() * R() * 0.05, 0.012, R() * 6, S() * 2, 0.05, 0.04, 0.035, 0.85, -0.02, 0.2); } /* and ash, which does not shine */ break; }
      case 'vigilEnded': motes(x, 0, z, 120, 10, 3, 0.4, 4, 7, 1.5); break;
      case 'ghostWarn': P(GLOWDISC, 0, x, 0.06, z, 0, 0, 0, 0.95, 0.62, 0.62, 0, 0, 1, 0.70, 0.32, 1.5, 0, 0); P(SHAFT, 0, x, 0.04, z, 0, 0, 0, 0.98, 0.16, 2.1, 0, 0, 1, 0.72, 0.36, 0.8, 0, 0); motes(x, 0.05, z, 5, 0.35, 0.1, 0.9, 0.7, 0.8, 1.8, 0.012); ripples.drop(x, z, 0.12, 0.25); break;
      case 'ghostSpear': spear(x, z, .63 + R() * .10, 0.10); spear(x + S() * 0.28, z + S() * 0.28, .53 + R() * .11, 0.26); spear(x + S() * 0.34, z + S() * 0.34, .49 + R() * .11, 0.32); crown(x, z, 0.55, 0.75, 0.6, 0.45); drops(x, z, 18, 1.1, 3.4, 0.12); motes(x, 0.1, z, 14, 0.3, 2.2, 1.0, 0.25, 1.2, 2.4, 0.016); ripples.drop(x, z, 0.6, 0.3); break;
      case 'fog': mist(x, 0.9, z, 8, 0.5, 0.6, 0.18, 0.4, 1.3, 1.6, 1.15, dx, dz); break;
      case 'gateClose': mist(x, 0.3, z, 16, 1.6, 0.8, 0.22, 0.5, 1.9, 2.2, 1.15); break;
      case 'bannerLift': motes(x, 0.2, z, 40, 0.8, 2.6, 0.4, 1.5, 3.5, 1.6); break;
    }
  }
  let ex = 0, ey = 0, ez = 0, er = 0, ea = 0, mo = 0, ma = 0;
  function update(dt: number, time: number) {
    now = time; bodies = false; if (er > 0) { ea += dt * er; while (ea >= 1) { ea--; const t = R() * 6.283; P(EMBER, 0, ex + S() * 0.16, ey + R() * 0.1, ez + S() * 0.16, Math.cos(t) * 0.22, 0.5 + R() * 1.3, Math.sin(t) * 0.22 - 0.1, 1.1 + R() * 2.2, 0.006 + R() * R() * 0.013, 0.004, 0, 0, 1, 0.40, 0.09, 3 + R() * 2, -0.12, 0.5); } }
    if (mo > 0) { ma += dt * mo * 26; while (ma >= 1) { ma--; const f = stage.focus, t = R() * 6.283, r = 2 + Math.sqrt(R()) * 15; P(MOTE, 0, f.x + Math.cos(t) * r, 0.1 + R() * 2.4, f.z + Math.sin(t) * r, S() * 0.15, 0.10 + R() * 0.3, S() * 0.15 - 0.1, 4 + R() * 5, 0.008 + R() * 0.012, 0.008, 0, 0, 1, 0.72, 0.36, 1.1 * mo, 0, 0.05); } }
  }
  function flush() {
    pm.visible = now < until; bore.show(now); sm.visible = now < sUntil; torn.flush(now);
    if (dirtyN) { ib.clearUpdateRanges(); if (dirtyN >= MAX) ib.addUpdateRange(0, MAX * D); else { const e = dirtyA + dirtyN; ib.addUpdateRange(dirtyA * D, (Math.min(e, MAX) - dirtyA) * D); if (e > MAX) ib.addUpdateRange(0, (e - MAX) * D); } ib.needsUpdate = true; dirtyA = -1; dirtyN = 0; }
  }
  return { cue, trail, ripple, update, embers(x, y, z, rate) { ex = x; ey = y; ez = z; er = rate; }, motes(a) { mo = a; } };
}
