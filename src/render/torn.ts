// Water, mud and blood torn into the air. One strip of film, laid down along whatever cut the surface and then flown by the vertex shader:
// every pair of neighbours is one instance, every row of the strip was thrown at its own speed, and age eats holes into it until only
// threads are left, then beads. One draw call, nothing allocated after the start.
import * as THREE from 'three';

export const LANES = 6, N = 64, S = N + 1, D = 12;
export const HEAVE = 0, SKIRT = 1, WAKE = 2, CROWNS = 3, CROWNS2 = 4, BLEED = 5;

/** four smooth noises side by side in one small tile: a look costs one read instead of a page of arithmetic */
let tile: THREE.DataTexture | undefined;
export function grain(): THREE.DataTexture {
  if (tile) return tile; const M = 128, d = new Uint8Array(M * M * 4); let a = 20931; for (let i = 0; i < d.length; i++) { a = (a * 48271) % 2147483647; d[i] = a >> 8 & 255; }
  tile = new THREE.DataTexture(d, M, M, THREE.RGBAFormat); tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.magFilter = THREE.LinearFilter; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.generateMipmaps = true; tile.needsUpdate = true; return tile;
}
export const GRAIN = /* glsl */`uniform sampler2D uGrain; vec4 grain(vec2 p){ vec2 i=floor(p), f=fract(p); return texture2D(uGrain,(i+f*f*(3.-2.*f)+.5)/128.,-.5); }`;

const VS = /* glsl */`
attribute vec4 aP,aV,aL,bP,bV,bL; varying vec3 vW; varying vec4 vT; varying vec3 vK; varying float vAir; varying vec3 vSky; varying float vSun; varying vec4 vFog;
#include <unk_noise>
#include <unk_fog>
uniform float unkTime;
void main(){
  gl_Position=vec4(2.,2.,2.,1.); if(gl_InstanceID%${S}==${N}||bL.y>4.||aP.w<-1e5||bP.w<aP.w-1e-4) return; float K=mix(aL.y>4.?aL.y-8.:aL.y,bL.y,position.x);
  float q=position.x, v=position.y; vec4 P=mix(aP,bP,q), V=mix(aV,bV,q); V.y=mix(aV.y,bV.y,q*q*(3.-2.*q)); float u=mix(aL.x,bL.x,q), life=aL.w, t=unkTime-P.w; if(t<0.||t>life) return;
  int kind=int(K+.5); float n=unkN2(vec2(u*4.3+aL.z*17.,aL.z*5.)), n2=unkN2(vec2(u*13.+aL.z*7.,v*3.+aL.z)); vec3 p; float g=9.8;
  if(kind==2){ float e=(1.-exp(-2.2*t))/2.2; vec3 d=normalize(V.xyz), w=normalize(cross(d,vec3(d.z,.35+aL.z,-d.x)));  // blood: free in the air, opens across its flight like a torn cloth
    p=P.xyz+V.xyz*e*(.75+.5*n)+w*(v-.5+(n2-.5)*.5)*(.035+V.w*(.12+e*(1.5+1.7*n))); p.y-=g*.42*t*t; vAir=1.; }
  else { float dr=.9, e=(1.-exp(-dr*t))/dr, n3=unkN2(vec2(u*9.7+aL.z*31.,aL.z*11.+t*.7)); float r=v*(.50+.55*n+.42*(n3-.35)*v)+(n2-.5)*.14*v; // rows of water: the foot of the sheet stays with the pool, the rim flies, in fingers, and each finger goes its own way
    vec2 along=bP.xz-aP.xz; along/=max(length(along),1e-3); p=P.xyz; p.xz+=V.xz*e*(.10+.90*v)*(.62+.76*n2)+along*(n3-.5)*v*v*V.y*e*.62; p.y+=V.y*r*e-.5*g*t*t*smoothstep(0.,.25,v); float low=.050; vAir=smoothstep(low-.05,low+.05,p.y+(1.-v)*.04); p.y=max(p.y,low); }
  vW=p; vT=vec4(u+aL.z*9.,v,t/life,kind==2?.35:max(V.y*V.y/19.6+length(V.xz)*.26,.12)); vK=vec3(K,aL.z,max(V.w,.01));
  vec3 D=p-cameraPosition; float dist=length(D); D/=dist; vSky=unkFogColor(vec3(D.x,.18,D.z)); vSun=max(dot(D,unkSun),0.); vFog=vec4(unkFogColor(D),unkFogAmount(cameraPosition,D,dist)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const FS = /* glsl */`
varying vec3 vW; varying vec4 vT; varying vec3 vK; varying float vAir; varying vec3 vSky; varying float vSun; varying vec4 vFog;
#include <unk_depth>
#include <unk_fog>
#include <unk_visibility>
${GRAIN}
void main(){
  if(vAir<.01||vT.z>.97) discard; float u=vT.x, v=vT.y, k=vT.z, w=v*vT.w, z=1./gl_FragCoord.w, sf=clamp((unkSceneZ(gl_FragCoord.xy)-z)/.10+.15,0.,1.)*smoothstep(.8,3.4,z); if(sf<=.0) discard;
  // threads run the way the water was thrown; the finer the older
  float a1=grain(vec2(u*7.+w*2.,w*2.6-k*1.5)).r, a2=grain(vec2(u*21.-w*3.+a1*7.,w*5.5-k*2.5+a1*2.)).g; // each scale is bent by the one above it: threads cross and curl
  #ifdef SMALL
  if(v+(a2-.5)*.62+(a1-.5)*.50>1.11) discard;
  vec2 a34=vec2(grain(vec2(u*58.+w*5.+a1*15.-a2*6.,w*15.-k*4.+a2*4.)).b,grain(vec2(u*62.+a2*5.,w*54.-k*9.+a1*5.)).a); float a3=a34.x, a4=a34.y; // a small picture cannot show the finest one: one look for both
  #else
  float a3=grain(vec2(u*33.+w*5.+a1*13.-a2*7.,w*19.-k*4.+a2*7.-a1*5.)).b, a4=grain(vec2(u*84.+a2*7.,w*76.-k*12.+a1*6.)).a;
  float fine=1.-smoothstep(2.,6.,z); if(fine>0.){ a2=mix(a2,a4,fine*.30); a4=mix(a4,grain(vec2(u*170.+w*9.,w*150.-k*20.)).r,fine*.7); a3=mix(a3,a4,fine*.30); }
  #endif
  bool red=vK.x>1.5; float mud=min(vK.x,1.), edge=v+(a2-.5)*.62+(a1-.5)*.50+(a3-.5)*.22, lip=smoothstep(1.,.80,edge)*smoothstep(0.,.05,v+.03), rim=smoothstep(.62,.84,edge)*lip*(1.-k), str, a;
  if(red){ float age=clamp(k*3.2+.10+(a1-.5)*.5+.55*abs(v-.5),0.,1.); // thicker than water: never a veil. It is eaten from the edges into cords, the cords into beads
    float net=mix(a1*.45+a2*.55,mix(a3*.6+a2*.4,a4*.75+a2*.25,smoothstep(.5,.95,age)),smoothstep(.10,.45,age)), th=mix(.36,.68,smoothstep(.0,.9,age));
    str=smoothstep(th-.015,th+.045,net); a=str*.96*smoothstep(1.,.90,edge)*smoothstep(0.,.05,v+.03)*(1.-smoothstep(.70,1.,k)); }
  else { // one sheet, eaten through: the holes grow until only cords are left, the cords thin out and are gone. It never breaks into drops here, those fly on their own: a strip is pulled many times its length and seen from its edge, and every small mark on it turns into a scratch
    float age=clamp(k*2.3+v*.45-.14+(a1-.5)*.45,0.,1.), th=mix(.20,.66,smoothstep(.02,.85,age)), n=a1*.54+a2*.46+(a3-.5)*.10*(1.-age);
    vec3 ray=vW-cameraPosition; float px=length(fwidth(ray/length(ray)))*length(ray), gu=length(vec2(dFdx(u),dFdy(u)))+1e-5, gw=length(vec2(dFdx(w),dFdy(w)))+1e-5, lean=max(smoothstep(1.5,3.2,length(fwidth(vW))/max(px,1e-5)),smoothstep(2.2,5.,max(gu/gw,gw/gu))); // seen from its edge, or pulled out long
    float keep=(1.-lean)*(1.-smoothstep(.10,.55,age)); a3=mix(a2,a3,keep); a4=mix(a1,a4,keep);
    str=smoothstep(th-.04,th+.06+.20*age,n); a=str*(.42+.34*a2+.22*smoothstep(.16,.02,abs(n-th-.05)))*(1.-.88*lean)*lip*vAir*(1.-smoothstep(.20,.52,k+(a1-.5)*.30))*min(vK.z*2.2,1.)*mix(.60,1.,smoothstep(.12,.8,vT.w)); }
  float foam=red?0.:smoothstep(.62,.86,edge*.55+a2*.42+a3*.22)*(1.-smoothstep(.30,.75,k));
  a*=sf; if(a<.012) discard;
  float s4=vSun*vSun*vSun*vSun; vec3 sun=unkSolar*unkVisibility(vW);
  if(red){ vec3 c=vec3(.120,.006,.005)*(min(vSky,vec3(1.))*(.8+.5*a3)+.07)+vec3(.42,.026,.014)*sun*s4*.22*(1.-str*.8)+vec3(.16,.08,.07)*vSky*rim*.5; gl_FragColor=vec4(mix(c,vFog.rgb,vFog.a)*a,a); return; }
  // it has no light of its own: it shows what is behind it, a little bent and a little darker, and burns only where the sun stands behind it
  float back=s4*(.35+.65*s4), thin=.25+1.5*a3*a3;
  #ifdef SMALL
  float fr=.22; vec3 thru=vSky*.62;
  #else
  vec3 V=normalize(vW-cameraPosition), nn=normalize(cross(dFdx(vW),dFdy(vW))+vec3(0.,1e-6,0.)); if(dot(nn,V)>0.) nn=-nn;
  float fr=.04+.96*pow(1.-max(dot(-V,nn),0.),4.); vec3 thru=texture2D(unkScene,clamp(gl_FragCoord.xy*unkView.xy+nn.xy*.014+(vec2(a3,a4)-.5)*.022,.002,.998)).rgb;
  #endif
  vec3 c=thru*(.70+.34*a4)+vSky*(.08+.22*fr+.16*rim)*(.6+.8*a3)+sun*back*(.16+.62*thin*(.4+rim)+.5*foam);
  c=mix(c,vSky*(.34+.36*a3+.22*a4)+sun*(.05+back*.9)*(.5+.8*a4),foam*.62);
  vec3 dirt=vec3(.20,.155,.112)*(vSky*(.75+.7*a3)+sun*(.03+.35*s4))+vec3(.55,.52,.48)*vSky*(fr*.35+rim*.22+smoothstep(.62,.85,a3)*.14);
  c=mix(c,dirt,mud*.82); a=mix(a,min(a*1.35,1.),mud); gl_FragColor=vec4(mix(c,vFog.rgb,vFog.a)*a,a); }`;

export class Torn {
  readonly mesh: THREE.Mesh; private d = new Float32Array(LANES * S * D); private b: THREE.InstancedInterleavedBuffer; private head = new Int32Array(LANES); private open = new Uint8Array(LANES); private len = new Float32Array(LANES); private seed = new Float32Array(LANES); private until = -1; private dirty = 0; private rnd = 0.37;
  constructor(low: boolean, mat: (v: string, f: string) => THREE.ShaderMaterial) {
    const g = new THREE.InstancedBufferGeometry(), C = low ? 1 : 3, R = low ? 7 : 10, p: number[] = [], ix: number[] = [];
    for (let i = 0; i <= C; i++) for (let j = 0; j <= R; j++) p.push(i / C, j / R, 0); for (let i = 0; i < C; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); this.b = new THREE.InstancedInterleavedBuffer(this.d, D, 1); this.b.setUsage(THREE.DynamicDrawUsage);
    // both ends of a piece come out of one list: the far end is simply the next entry
    ['aP', 'aV', 'aL', 'bP', 'bV', 'bL'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = LANES * S - 1;
    for (let i = 0; i < LANES * S; i++) { this.d[i * D + 3] = -1e6; this.d[i * D + 9] = 9; }
    const m = mat(VS, FS); m.uniforms.uGrain = { value: grain() }; if (low) m.defines = { ...m.defines, SMALL: '' }; this.mesh = new THREE.Mesh(g, m);
  }
  /** the strip on this lane is finished; the next piece starts a new one */
  cut(lane: number) { this.open[lane] = 0; }
  /** one more end. v = how the lip is thrown, m/s; strength 0..1; kind 0 clear water .. 1 mud, 2 blood */
  lay(lane: number, now: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, strength: number, kind: number, life: number) {
    const i = this.head[lane], o = (lane * S + i) * D, d = this.d; const pi = (lane * S + (i + N - 1) % N) * D, start = !this.open[lane] || now - d[pi + 3] > .05 /* the weapon stood still: water thrown before and after the stop is not one sheet */;
    if (start) { this.rnd = (this.rnd * 7.13 + 0.317) % 1; this.seed[lane] = this.rnd; this.len[lane] = 0; } else this.len[lane] += Math.hypot(x - d[pi], z - d[pi + 2], y - d[pi + 1]) || 0.02;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = strength; d[o + 8] = this.len[lane]; d[o + 9] = kind + (start ? 8 : 0); d[o + 10] = this.seed[lane]; d[o + 11] = life;
    if (i === 0) d.copyWithin((lane * S + N) * D, o, o + D);
    this.open[lane] = 1; this.head[lane] = (i + 1) % N; this.dirty |= 1 << lane; this.until = Math.max(this.until, now + life);
  }
  flush(now: number) {
    this.mesh.visible = now < this.until; if (!this.dirty) return; this.b.clearUpdateRanges();
    for (let l = 0; l < LANES; l++) if (this.dirty >> l & 1) this.b.addUpdateRange(l * S * D, S * D); this.b.needsUpdate = true; this.dirty = 0;
  }
}
