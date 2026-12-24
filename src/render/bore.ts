// The wave he stamps out of the pool. One body of water: a long back, a crest that leans over, a lip that falls, a face the light comes through.
// Its front stands exactly where the rules put it, r0 to r1 in `dur` seconds, because the player times his roll by it; only then does it slow and sink.
import * as THREE from 'three';

const WAVES = 3;
const VS = /* glsl */`
#include <unk_noise>
#include <unk_fog>
uniform float unkTime; attribute vec4 aR,aT; varying vec3 vW,vN; varying vec4 vI; varying vec4 vFog; varying vec3 vSky; varying float vBr;
float t,k,R0,H,br;
// a: round the ring, v: from the tail of the wave over the crest and the lip down to its toe
vec3 at(float a,float v){
  vec2 d=vec2(sin(a),cos(a)); float n1=unkN2(d*2.3+aT.w*7.), n2=unkN2(d*7.1+aT.w*3.+t*.8), n3=unkN2(d*24.+vec2(t*2.1,-t))*.6+unkN2(d*55.-vec2(t*3.,t*2.))*.4;
  float R=R0+(n1-.5)*.34+(n2-.5)*.16; br=smoothstep(.30,.72,n1*.55+n2*.45+.12*sin(t*7.+a*3.)); float h=H*(.60+.34*n1+.34*n2*n2+.12*n3);
  vec2 g=aR.xy+d*R; float lens=distance(g,cameraPosition.xz); h*=mix(.16,1.,smoothstep(1.2,4.2,lens)); // it goes by under the eye, never through it
  float s,y; if(v<.56){ float q=v/.56; s=-2.3*(1.-q)*(1.-.25*q)-.20; y=q*q*(1.6-.6*q)+.075*sin((1.-q)*13.-t*5.)*q*(1.-q)*4.; }
  else if(v<.80){ float q=(v-.56)/.24; s=-.20+q*(.14+.30*br+(n3-.5)*.34*q); y=1.+(n3-.45)*.34*q-.08*q-(.08+.36*br)*q*q; }
  else { float q=(v-.80)/.20, ls=-.06+.30*br+(n3-.5)*.34, ly=.84-.36*br+(n3-.45)*.34; s=ls-sin(q*2.2)*(.10+.24*br)*(1.-q*.5)+q*q*(.30-ls+.1*br); y=ly*(1.-q)*(1.-.25*q); }
  if(v>1.01){ float q=v-1.05, u=unkN2(d*13.+vec2(-t*1.3,t))*.6+unkN2(d*41.+t)*.4; s=-.14+q*(.10+.55*br)+q*q*.12; y=.93+q*(.20+1.25*u*u+.25*br)-q*q*(.10+.55*br); }
  else if(v>.44){ float m=smoothstep(.44,.62,v)*(1.-.85*smoothstep(.95,1.,v)), c1=unkN3(vec3(d*R0*3.1,v*5.-t*5.+n1*4.)), c2=unkN3(vec3(d*R0*7.7,v*9.-t*9.)); s+=((c1-.5)*.20+(c2-.5)*.15)*m; y+=((c1-.5)*.12+(c2-.5)*.13)*m*smoothstep(1.02,.86,v); s+=(unkN3(vec3(d*R0*2.6,v*2.2+n2*5.+t*1.5))-.5)*.30*m*smoothstep(.70,.86,v); } // it tumbles: lumps, not a roll
  float w=.55+.75*h; return vec3(g.x+d.x*s*w,.046+max(h*y,0.),g.y+d.y*s*w); }
void main(){
  t=unkTime-aT.x; k=t/aT.y; if(k<0.||k>=2.1){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float v0=(aR.w-aR.z)/aT.y, late=max(t-aT.y,0.); R0=min(mix(aR.z,aR.w,min(k,1.)),aR.w)+v0*.22*(1.-exp(-late/.22)); H=aT.z*smoothstep(-.02,.13,k)*(1.-.28*min(k,1.))*exp(-late*late*9.)*(1.-smoothstep(1.7,2.1,k));
  float a=position.x*6.2831853, v=position.y; vec3 p=at(a,v); vBr=br; float e=.012; float lo=v>1.01?1.05:0., hi=v>1.01?2.05:1.; vec3 pa=at(a+.02,v)-at(a-.02,v), pv=at(a,min(v+e,hi))-at(a,max(v-e,lo)); vN=normalize(cross(pv,pa)+vec3(0.,1e-5,0.)); vW=p;
  vI=vec4(v,a*R0,H/max(aT.z,.01),t); vec3 D=p-cameraPosition; float l=length(D); D/=l; vSky=unkFogColor(vec3(D.x,.18,D.z)); vFog=vec4(unkFogColor(D),unkFogAmount(cameraPosition,D,l)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const FS = /* glsl */`
#include <unk_noise>
#include <unk_sky>
#include <unk_visibility>
varying vec3 vW,vN; varying vec4 vI; varying vec4 vFog; varying vec3 vSky; varying float vBr; uniform sampler2D unkTile;
void main(){
  float v=vI.x, u=vI.y; vec3 D=vW-cameraPosition; float l=length(D); D/=l;
  float s=max(dot(D,unkSun),0.), s4=s*s*s*s, s16=s4*s4*s4*s4; vec3 sun=unkSolar*unkVisibility(vW), c; float al;
  if(v>1.01){ // what the crest throws: a film at its root, then threads, then beads. Bright only with the light behind it
    float q=v-1.05; vec4 a=texture2D(unkTile,vec2(u*1.9+q*.10,q*.34-vI.w*1.1)), b=texture2D(unkTile,vec2(u*5.3,q*.85-vI.w*2.3)); float g=a.a*.45+b.b*.75+a.b*.25, need=mix(.40,1.08,pow(q,.7));
    al=smoothstep(need,need+.10,g)*(1.-smoothstep(.75,1.,q))*(.85-.45*q); al*=smoothstep(.0,.30,vI.z)*smoothstep(.8,2.2,l); if(al<.06) discard;
    c=vSky*(.80+.25*b.a)+sun*(s4*.22+s16*.55+.05*(1.-s4)); // a drop shows what is behind it, turned over
  } else {
  // streaks are drawn up the face and thrown over with the lip; on the back they lie and are left behind
  float run=v<.56?v*2.2:.95+(v-.56)*1.5; vec4 a=texture2D(unkTile,vec2(u*.47,run*.60-vI.w*.55)), b=texture2D(unkTile,vec2(u*1.7+a.r*.34,run*.90-vI.w*.8+a.g*.26)), e=texture2D(unkTile,vec2(u*3.9+b.g*.42,run*3.3-vI.w*1.4+b.r*.42));
  vec3 n=normalize(vN); vec3 tn=normalize(cross(n,vec3(0.,1.,0.))+vec3(1e-4,0.,0.)); n=normalize(n+tn*((a.r-.5)*1.1+(b.r-.5)*.8+(e.r-.5)*.5)+vec3(0.,(a.g-.5)*.8+(b.g-.5)*.5,0.)); if(dot(n,D)>0.) n=-n;
  vec3 r=reflect(D,n); r.y=abs(r.y)+.01; float f=.03+.97*pow(1.-max(dot(-D,n),0.),5.);
  // dark at the foot, where it is a hand deep and full of clay; only the lip is thin enough for the light behind it
  float thin=smoothstep(.53,.62,v)*(1.-smoothstep(.64,.80,v))*(.15+1.5*a.a*a.a)*(.4+.6*b.a);
  vec3 up=unkSkyR(normalize(vec3(n.x*.7,abs(n.y)*.6+.55,n.z*.7)))*mix(1.,.62,smoothstep(.80,1.,v)); up*=.80/(.55+.55*max(up.r,up.g)); vec3 nb=normalize(vN); if(dot(nb,D)>0.) nb=-nb; float lit=.30+.45*max(dot(normalize(nb+n*.6+vec3(0.,.6,0.)),unkSun)*.7+.3,0.); // the light that falls on this side of it
  c=mix(vec3(.052,.048,.043),vec3(.165,.150,.128),smoothstep(.20,.62,v)*(.45+.55*a.b)*(1.-.75*smoothstep(.80,1.,v)))*(up+sun*.20*lit)+thin*(vSky*.26+sun*vec3(1.,.86,.62)*(s4*.24+s16*.60)); { vec3 q=unkSkyR(r); q*=1.6/(1.2+.6*max(q.r,q.g)); c=mix(c,v<.56?unkSkyR(r):q*.8,f*.9); }
  float q=a.b*.26+b.b*.36+e.b*.38, lip=smoothstep(.50,.66,v)*(1.-smoothstep(.80,.93,v)), need=mix(.70,mix(.48,.34,vBr),lip)-.10*smoothstep(.80,1.,v); float drip=texture2D(unkTile,vec2(u*1.35+a.r*.3,run*.22-vI.w*.25)).b; need-=.16*smoothstep(.76,.86,v)*smoothstep(.46,.64,drip); float fo=smoothstep(need-.12,need+.30,q+(e.r-.5)*.34); // foam that hangs over the face runs down it
  up=mix(up,vec3(dot(up,vec3(.3,.5,.2))),.35)+sun*.34*lit; c=mix(c,up*(.25+.42*e.a*b.a+.20*e.b)*(.66+.34*n.y)*(1.-.40*smoothstep(.80,.98,v))+thin*(vSky*.30+sun*(s4*.24+s16*.7)),fo*.9);
  float torn=smoothstep(.60,.76,v)*(1.-smoothstep(.80,.88,v)); // the lip is holes and fingers before it is drops
  al=smoothstep(0.,.46,v+(q-.5)*.20)*(1.-smoothstep(.92,1.,v))*smoothstep(.0,.30,vI.z)*smoothstep(.5,1.6,l); al=max(al*(1.-torn*(1.-smoothstep(.16,.30,q))),fo*al); if(al<.02) discard; }
  gl_FragColor=vec4(mix(c,vFog.rgb,vFog.a)*al,al); }`;

export class Bore {
  readonly mesh: THREE.Mesh; private r: THREE.InstancedBufferAttribute; private t: THREE.InstancedBufferAttribute; private i = 0; private until = -1;
  /** x, z, r0, r1, start, dur, power of the waves that are out */
  readonly out = Array.from({ length: WAVES }, () => new Float32Array(7));
  constructor(low: boolean) {
    const N = low ? 128 : 300, rows = low ? [0, .22, .42, .56, .68, .80, .88, 1] : [0, .10, .20, .30, .38, .46, .52, .56, .61, .66, .71, .76, .80, .84, .89, .94, 1], M = rows.length - 1, p: number[] = [], ix: number[] = [];
    for (let i = 0; i <= N; i++) for (const v of rows) p.push(i / N, v, 0); for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
    { const top = low ? [1.05, 1.5, 2.05] : [1.05, 1.25, 1.5, 1.75, 2.05], K = top.length - 1, o = (N + 1) * (M + 1); for (let i = 0; i <= N; i++) for (const v of top) p.push(i / N, v, 0); for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) { const a = o + i * (K + 1) + j, b = a + K + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); } }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.instanceCount = WAVES;
    this.r = new THREE.InstancedBufferAttribute(new Float32Array(WAVES * 4), 4); this.t = new THREE.InstancedBufferAttribute(new Float32Array(WAVES * 4).fill(-1e6), 4); g.setAttribute('aR', this.r); g.setAttribute('aT', this.t);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, side: THREE.DoubleSide, depthWrite: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }));
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 950; this.mesh.layers.enable(1); this.mesh.name = 'bore'; for (const o of this.out) o[4] = -1e6;
  }
  send(now: number, x: number, z: number, r0: number, r1: number, dur: number, h: number) {
    const i = this.i; this.i = (i + 1) % WAVES; this.r.setXYZW(i, x, z, r0, r1); this.t.setXYZW(i, now, dur, h, (x * 1.7 + z * 2.3 + now) % 9); this.r.needsUpdate = this.t.needsUpdate = true; this.out[i].set([x, z, r0, r1, now, dur, h]); this.until = Math.max(this.until, now + dur * 2.1);
  }
  show(now: number) { this.mesh.visible = now < this.until; }
}
