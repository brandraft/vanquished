// The host among the spears: a drowned army of mist and old gold, thousands strong, standing in ranks around the ring.
// Six men, each with his own way of standing and of going down (tools/host builds them from the player's own body and
// writes host.bin). Every man is skinned on the GPU: bones across, time down, one block of rows per man. So the state of
// the crowd is one uniform: (standing, kneelRadius, centre x, centre z). A man at distance r from the centre starts to
// kneel when the radius reaches him and rests when it is FRONT metres further.
import * as THREE from 'three';
import { rng, sstep, vnoise } from './kit.ts';
import { distantRank } from '../render/rank.ts';
import { W } from './material.ts';
import { groundH } from './ground.ts';
import { pathSD } from './collide.ts';
import type { View } from './flock.ts';

export const HOST = { /** metres of radius over which one man goes down */ FRONT: 9, first: 23.4, last: 118, /** radius at which the second man starts, when the centre is a man of the first rank */ GAP: 10, /** by here everyone rests */ ALL: 168 };
interface Head { frames: number; bones: number; men: { shield: boolean; cloak: boolean; spear: boolean; rag: boolean }[]; limbs: Record<number, { a: [number, number, number]; b: [number, number, number] }>; map: number[]; dir: Record<string, number[]> }
const url = `${import.meta.env.BASE_URL}assets/world/host.bin`, res = await fetch(url); if (!res.ok) throw new Error(`${url}: ${res.status}`);
const buf = await res.arrayBuffer(), [, hl] = new Uint32Array(buf, 0, 2), base = 8 + hl, H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))) as Head, { frames: FRAMES, bones: NB, men: MEN } = H, ROWS = FRAMES * MEN.length;
const SPEAR = 29, SHIELD = 30, CLOAK = 31, RAG = 32, HELM = 33; // the carried things; the rest is the player's skeleton

function anim(): THREE.DataTexture { const x = new THREE.DataTexture(new Uint16Array(buf, base + H.dir.anim[0], NB * 2 * ROWS * 4), NB * 2, ROWS, THREE.RGBAFormat, THREE.HalfFloatType); x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true; return x; }
function man(kind: number, lod: number): THREE.BufferGeometry {
  const d = H.dir[`${lod}/${kind}`], n = d[0], s = new Uint16Array(buf, base + d[8], n * 4), f = new Float32Array(n * 3), g = new THREE.BufferGeometry(); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[i * 3 + k] = d[2 + k] + s[i * 4 + k] / 65535 * (d[5 + k] - d[2 + k]);
  g.setAttribute('position', new THREE.BufferAttribute(f, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + d[9], n * 4), 4, true)); g.setAttribute('surf', new THREE.BufferAttribute(new Uint8Array(buf, base + d[10], n * 4), 4, false)); g.setAttribute('bone', new THREE.BufferAttribute(new Uint8Array(buf, base + d[11], n * 4), 4, false)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, base + d[12], d[1]), 1)); return g;
}
/** the distant ranks wear the same: a coat, an iron head, hide below the knee, wood, paint, wool */
function dressed(g: THREE.BufferGeometry): THREE.BufferGeometry { const b = g.getAttribute('bone'), s = g.getAttribute('surf'), M = H.map, of: Record<number, number> = { [M[2]]: 0, [M[8]]: 7, [M[10]]: 7, [SHIELD]: 13, [SPEAR]: 1, [CLOAK]: 4 }; const p = g.getAttribute('position');
  for (let i = 0; i < b.count; i++) { const k = b.getX(i), y = p.getY(i); s.setX(i, of[k] ?? 16); if (k === M[0] || k === M[1]) { const q = y < 0.6 ? 0.88 : y > 1.3 && y < 1.45 ? 0.84 : 1; p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); } } return g; } // 16: the same coat, its hem in rags. The shoulders slope
/** where they stand: companies that have drawn together, holes where men are missing, and never two of a kind side by side. x y z yaw | height seed man spear */
export function muster(): Float32Array {
  const R = rng(4107), D: number[] = [], cells = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor(x / 4 + 64) * 256 + Math.floor(z / 4 + 64);
  for (let r = HOST.first, row = 0; r < HOST.last; row++, r += 2.1 + r * 0.011) { const n = Math.floor(Math.PI * 2 * r / (1.42 + r * 0.013)); for (let i = 0; i < n; i++) {
    const a0 = (i + 0.5 * (row & 1) + (R() - 0.5) * 0.5) / n * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), knot = vnoise(c0 * r * 0.21 + 40, s0 * r * 0.21), pull = vnoise(c0 * r * 0.21 + 40 - s0 * 0.35, s0 * r * 0.21 + c0 * 0.35) - knot; // men drift towards the thick of their group
    const a = a0 + pull * 5.5 / r, rr = r + (R() - 0.5) * (row ? 1.3 : 0.6) + (row ? knot * 1.1 : 0), x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const seed = R(), pick = R(), tall = R(), turn = R(), pole = R(), gone = R(), co = vnoise(c0 * 5 + 31, s0 * 5 + r * 0.05), lane = Math.abs(((a / (Math.PI * 2) * 17 + 0.13 * Math.sin(r * 0.1)) % 1 + 1) % 1 - 0.5); if (lane < 0.035 || co < -0.42 || gone < 0.04 + 0.5 * sstep(0.02, -0.5, knot) || pathSD(x, z) < 1.1 || groundH(x, z) < -0.45) continue;
    let close = 9; const like = MEN.map(() => 36); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const j of cells.get(key(x + u * 4, z + v * 4)) ?? []) { const d = (D[j] - x) ** 2 + (D[j + 2] - z) ** 2; close = Math.min(close, d); like[D[j + 6]] = Math.min(like[D[j + 6]], d); } if (close < 1.0) continue;
    const best = Math.max(...like.map(d => Math.min(d, 16))), free = like.map((d, k) => k).filter(k => Math.min(like[k], 16) >= best * 0.8), k = free[Math.floor(pick * free.length)], c = key(x, z); if (!cells.has(c)) cells.set(c, []); cells.get(c)!.push(D.length);
    D.push(x, Math.min(Math.max(groundH(x, z), -0.12), 0.25) - 0.02, z, Math.atan2(-x, -z) + (turn - 0.5) * 0.5 + pull * 0.9, 1.05 + 0.20 * tall, seed, k, 0.80 + 0.32 * pole); } }
  // whoever stands in another man's back has left
  const keep: number[] = []; for (let i = 0; i < D.length; i += 8) { let c = 9; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const j of cells.get(key(D[i] + u * 4, D[i + 2] + v * 4)) ?? []) if (j < i) c = Math.min(c, Math.hypot(D[j] - D[i], D[j + 2] - D[i + 2])); if (c > 1.25) for (let k = 0; k < 8; k++) keep.push(D[i + k]); }
  // the first to kneel has a picture to himself: whoever stands closest behind him has moved over
  { let f = -1, b = 1e9; const fx = Math.sin(2.238) * HOST.first, fz = Math.cos(2.238) * HOST.first, d = (i: number, x: number, z: number) => Math.hypot(keep[i] - x, keep[i + 2] - z); for (let i = 0; i < keep.length; i += 8) if (keep[i + 6] === 3 && Math.hypot(keep[i], keep[i + 2]) <= HOST.first + 0.8 && d(i, fx, fz) < b) { b = d(i, fx, fz); f = i; }
    for (let i = 0; i < keep.length; i += 8) { const l = d(i, keep[f], keep[f + 2]); if (i === f || l > 2) continue; const r = Math.hypot(keep[f], keep[f + 2]), tx = -keep[f + 2] / r, tz = keep[f] / r, s = Math.sign((keep[i] - keep[f]) * tx + (keep[i + 2] - keep[f + 2]) * tz) * 0.29; keep[i + 3] += -0.6; keep[i] += tx * s; keep[i + 2] += tz * s; } }
  return new Float32Array(keep);
}

const VS = /* glsl */`
attribute vec4 bone, surf, o, e; uniform sampler2D uAnim; uniform vec4 uHost; uniform float unkTime;
varying vec3 vP, vN, vR, vQ; varying vec4 vK; varying vec2 vS; flat varying vec3 vB; invariant gl_Position;
vec3 rot(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
void pose(float b, float f, vec3 p, vec3 n, out vec3 P, out vec3 N){ vec4 q=normalize(textureLod(uAnim,vec2((b*2.+.5)/${(NB * 2).toFixed(1)},f),0.)); vec3 t=textureLod(uAnim,vec2((b*2.+1.5)/${(NB * 2).toFixed(1)},f),0.).xyz; P=rot(q,p)+t; N=rot(q,n); }
void main(){
  float ring=length(uHost.zw), out_=length(o.xz), r, wide=${HOST.FRONT.toFixed(1)};
  if(ring<20.){ r=distance(o.xz,uHost.zw)-(e.y-.5)*3.4; }
  else { // it begins with one man of the first rank; the next beside him, round the whole ring; then the ranks behind
    float along=distance(o.xz/out_*ring,uHost.zw), back=max(0.,out_-ring-1.); r=distance(o.xz,uHost.zw)<.4?0.:${HOST.GAP.toFixed(1)}+.42*along+1.15*back-(e.y-.5)*mix(2.2,7.,min(1.,back*.1)); wide+=max(0.,r-${HOST.GAP.toFixed(1)})*.16; }
  float k=clamp((uHost.y-r)/wide,0.,1.), f=(e.z*${FRAMES.toFixed(1)}+k*${(FRAMES - 1).toFixed(1)}+.5)/${ROWS.toFixed(1)};
  float reach=${HOST.first.toFixed(1)}+${(HOST.last - HOST.first + 10).toFixed(1)}*pow(uHost.x,1.5), pres=smoothstep(0.,1.,(reach-length(o.xz)+e.y*5.)/9.)*smoothstep(0.,.12,uHost.x);
  float o2=fract(e.y*13.7)<.5?1.:-1.; vec3 p=position,n=normal; float d0=distance(cameraPosition,o.xyz);
  bool pole=bone.x==${SPEAR}., rag=bone.x==${RAG}.; if(pole) p.xz+=n.xz*max(0.,d0*.00055-.010); if(pole||rag) p.y*=e.w;
  if(bone.x==${SHIELD}.){ float a=(fract(e.y*41.)-.5)*mix(.62,.22,k), sa=sin(a), ca=cos(a); vec2 h=vec2(.39,.98); p.xy=h+mat2(ca,sa,-sa,ca)*(p.xy-h); n.xy=mat2(ca,sa,-sa,ca)*n.xy; } // it hangs from a tired hand, each at its own slant
  bool gone=pole&&e.z==3.||rag&&fract(e.y*5.1)<.45||bone.x==${HELM}.&&e.z!=2.&&fract(e.y*3.3)<.16; // what time has taken from this one
  float own=distance(o.xz,uHost.zw)<.4?0.:1.; if(bone.x==${HELM}.||bone.x==34.){ vec3 w=(vec3(fract(e.y*61.),fract(e.y*83.),fract(e.y*47.))-.5)*vec3(.30,.70,.42)*own, c0=vec3(0.,1.56,0.); p-=c0; p+=cross(w,p); n+=cross(w,n); p+=c0; } // each neck gives way in its own direction
  vec3 A,Na; pose(bone.x,f,p,n,A,Na); if(bone.z<254.){ vec3 C,Nc; pose(bone.y,f,p,n,C,Nc); float w=bone.z/255.; A=mix(C,A,w); Na=mix(Nc,Na,w); }
  if(pole||rag) A.xz+=A.y*(vec2(e.y,fract(e.y*7.3))-.5)*.06; // no two hold it alike
  A.xz+=max(A.y,0.)*(vec2(fract(e.y*17.),fract(e.y*23.))-.5)*vec2(.11,.12)*(1.-.30*k)*own; // nor stand quite upright
  if(bone.x==${SHIELD}.) A.xz+=(A.y-1.)*(vec2(fract(e.y*11.),fract(e.y*31.))-.5)*vec2(.30,.22)*(1.-k); // some have let it sink outwards
  A.x*=o2; Na.x*=o2;
  A.x+=sin(unkTime*.55+e.y*40.)*.008*A.y*(1.-.6*k); // breathing, barely
  vR=position; vQ=normal; vS=surf.yz/255.; vB=vec3(bone.x,surf.x,ring>20.?1.45-.45*own:1.); /* the first man: a little more of the sky */ float s=sin(o.w),c=cos(o.w); mat3 R=mat3(c,0.,-s,0.,1.,0.,s,0.,c); vP=o.xyz+R*A*e.x; vN=R*Na; vK=vec4(k,pres,e.y,d0);
  gl_Position=pres<.002||gone?vec4(2.,2.,2.,1.):projectionMatrix*(viewMatrix*vec4(vP,1.)); }`;
const FS = /* glsl */`
varying vec3 vP, vN, vR, vQ; varying vec4 vK; varying vec2 vS; flat varying vec3 vB; uniform sampler2D uNoise; uniform vec4 uHost; uniform float unkTime, uDepth; uniform vec3 unkLight;
#include <unk_fog>
#include <unk_visibility>
#include <unk_fill>
void main(){
  vec3 V=cameraPosition-vP; float t=length(V); V/=t; vec3 N=normalize(vN); if(dot(N,V)<0.) N=-N;
  float bone=vB.x, m=vB.y, sd=vK.z, solid=smoothstep(.30,.92,uHost.x); vec3 an=abs(vQ);
  vec2 uv=an.y>max(an.x,an.z)*1.3?vR.xz:an.x>an.z?vR.zy:vR.xy, so=vec2(sd*7.3,sd*3.1);
  // two looks at one small picture: hand-wide and thread-fine. Its mip levels are flat, so what is too small to see is not there
  vec4 g=texture2D(uNoise,uv*1.7+so), q=texture2D(uNoise,uv*vec2(8.,6.3)+so.yx);
  if(bone==${CLOAK}.&&(vR.y<.40+.40*smoothstep(.36,.92,g.b)+.34*smoothstep(.35,.75,texture2D(uNoise,uv*vec2(4.3,.35)+so).r)+(q.b-.5)*.05||g.r>.77+.5*max(0.,vR.y-.95))) discard; // tongues and holes, where it wore through
  if(bone==${RAG}.&&vR.y<2.93&&g.r*.75+q.b*.25>.78-.20*(2.93-vR.y)) discard;
  if(m==16.&&vR.y<.46+.62*smoothstep(.30,.95,texture2D(uNoise,uv*vec2(3.1,.6)+so).r)*.5) discard;
  float drift=.5; if(solid<1.||vK.y<.999) drift=textureLod(uNoise,vec2(vP.x*.21+vP.z*.17+sd,vP.y*.20-unkTime*.030),0.).r; // the air that eats at him: gone once he stands
  float foot=mix(smoothstep(.03,mix(1.25,.34,vK.x),vP.y+(drift-.5)*mix(1.1,.35,vK.x)),1.,solid), hold=smoothstep(0.,.30,vK.y*1.32-.02-drift*.62-g.g*.38), near=smoothstep(4.,10.,t);
  float a=(.18+.82*foot)*hold*near*mix(.62+.38*smoothstep(.30,.62,drift),1.,max(vK.x*.85,solid)); if(a<.03||vP.y<.04) discard; if(uDepth>.5){ gl_FragColor=vec4(0.); return; } // the depth pass needs no colour
  float ao=vS.x, nv=max(dot(N,V),0.), sun=max(dot(N,unkLight),0.), back=smoothstep(-.35,.9,dot(-V,unkSun)), rise=vK.x*(1.-vK.x)*4., far=smoothstep(12.,26.,t); vec3 air=unkFogColor(-V), gold=unkSolar*unkVisibility(vP);
  bool iron=m<.5, mail=m==12., cloth=m==4.||m==5.||m==6.||m>=14., hide=m==7., paint=m==13., bare=m==3.; if(bone==${SPEAR}.) ao=1.;
  // ── what he is made of: colour, how much of it is bare metal, how it takes the light at its edge
  vec3 alb, fuzz=vec3(0.); float metal=0., glint=0., h=fract(sd*97.3);
  if(cloth){ // wool and linen: walnut, madder gone brown, woad gone grey, never dyed. The cloak came from somebody else
    if(m<14.) h=fract(h*3.7+.31); vec3 dye=h<.30?vec3(.056,.040,.028):h<.50?vec3(.056,.031,.025):h<.72?vec3(.045,.045,.044):vec3(.080,.068,.052);
    alb=dye*(.46+.36*q.b+.72*q.g)*mix(1.03,.92,g.b)*mix(.88,1.06,g.g); alb=mix(alb,alb*1.25+.008,vS.y*.35); if(t<16.) alb*=mix(.72+.56*textureLod(uNoise,uv*vec2(23.,19.)+so,log2(1.+t*.8)).g,1.,smoothstep(8.,16.,t)); fuzz=dye*1.3+.012; }
  else if(iron||mail){ float pit=1.-smoothstep(.02,.22,q.a), rub=vS.y+(q.g-.5)*.50+(g.g-.5)*.35; metal=smoothstep(.26,.56,rub)*(1.-pit*.7)+smoothstep(.80,.92,q.b)*smoothstep(.45,.75,g.g)*.35; if(bone==${SHIELD}.) metal*=smoothstep(.42,.60,g.r); if(mail) metal=.22*smoothstep(.55,.85,q.g);
    alb=mix(vec3(.034,.019,.012),vec3(.080,.047,.029),smoothstep(.30,.95,q.g*.65+g.g*.35)); alb=mix(alb,vec3(.036,.033,.031),smoothstep(.36,.66,g.b)*.75)*(1.-.55*pit); glint=.02; }
  else if(paint){ // four old coats: scoured boards, red halved with bare wood, soot with an ochre bend, woad with a pale cross. Blades have been here
    vec2 c=vR.xy-vec2(.39,.84); float k=fract(sd*31.7)*4., seam=smoothstep(.0,.006,abs(fract(c.x/.088+.5)-.5)*.088), age=.28+.24*fract(sd*19.); vec3 wood=vec3(.056,.044,.033)*(.45+.85*q.b)*(.45+.55*seam), A=vec3(.070,.058,.044), B=A;
    if(k<1.) age=1.2; else if(k<2.){ A=vec3(.080,.025,.017); B=c.x>0.?A:wood*1.1; } else if(k<3.){ A=vec3(.019,.018,.017); B=abs(c.y-c.x*1.25+.03)<.075?vec3(.120,.070,.020):A; } else { A=vec3(.030,.040,.052); B=min(abs(c.x),abs(c.y-.10))<.042?vec3(.088,.077,.058):A; }
    float left=smoothstep(age-.10,age+.10,1.-(q.g*.42+g.g*.28+g.b*.40)+.10-.35*smoothstep(.10,.42,abs(c.y+.02)));
    alb=mix(wood,B*(.70+.6*q.g),left); for(int i=0;i<2;i++){ float z=fract(sd*(53.+37.*float(i))), an2=fract(z*17.)*3.14, y=(c.x-(z-.5)*.42)*sin(an2)+(c.y-(fract(z*7.)-.5)*.6)*cos(an2), w=step(float(i)*.55,fract(sd*41.))*step(abs((c.x-(z-.5)*.42)*cos(an2)-(c.y-(fract(z*7.)-.5)*.6)*sin(an2)),.05+.09*fract(z*29.)); y+=(q.g-.5)*.012; alb=mix(alb,alb*.22,smoothstep(.0045,.001,abs(y))*w); alb=mix(alb,alb*1.5+.008,smoothstep(.004,.0,abs(y+.005))*w); } }
  else if(hide){ alb=vec3(.034,.022,.015)*(.55+.75*q.g)*mix(.40,1.,smoothstep(.0,.16,q.a)); alb=mix(alb,vec3(.085,.058,.038),smoothstep(.35,.9,vS.y+(q.g-.5)*.4)*.6); glint=.035; }
  else if(bare) alb=vec3(.098,.076,.056)*(.5+.6*q.g)*mix(.55,1.,ao);
  else alb=vec3(.062,.052,.041)*mix(.45+.9*q.b,.9,far); // ash wood gone grey
  // ── the field climbs him: soaked below, dried pale where it stopped
  if(bone<${SPEAR}.||bone==${CLOAK}.){ float top=(bone==${CLOAK}.?.80:.46)+.22*(fract(sd*61.)-.5)+(g.r-.5)*.50+(g.g-.5)*.12+(q.g-.5)*.08, mud=1.-smoothstep(top-.07,top,vR.y), dry=smoothstep(top-.26,top-.03,vR.y)*mud; vec3 M=mix(vec3(.026,.020,.014),vec3(.128,.112,.088),dry*(.45+.55*q.g))*(.70+.45*g.g)*mix(.6,1.,smoothstep(0.,.14,g.a));
    alb=mix(alb,M,mud*(bone==${CLOAK}.?.70:.94)); metal*=1.-mud; glint*=1.-mud; fuzz*=1.-.7*mud; }
  else if(bone==${SHIELD}.) { float mud=1.-smoothstep(.02,.13,vR.y-.42-(g.b-.5)*.3); alb=mix(alb,vec3(.060,.048,.034)*(.6+.7*q.g),mud*.8); metal*=1.-mud; }
  float wet=1.-smoothstep(.05,.17+.08*g.b,vP.y); alb*=1.-.5*wet;
  // ── the light of the player's own material, made cheap: sky and field around him, a low sun, and an edge
  vec3 body=vec3(0.), lit=vec3(0.);
  if(solid>0.){ vec3 sky=unkIrradiance(N); float e2=(1.-nv)*(1.-nv), rimS=smoothstep(-.027,.45,dot(N,unkSun)), micro=mix(.55,1.,q.g);
    if(cloth) sun*=mix(.72,1.05,q.g); float sh=cloth?mix(.50,1.,ao):ao; vec3 warm=gold*1.9; body=alb*(1.-metal)*(sky*vB.z*sh+(cloth?warm*.76:bare||hide?warm*.7:warm)*sun*sh*(cloth?1.:ao));
    lit=fuzz*(e2*e2*back*rimS*.95*warm)*ao;                                                      // wool holds a dull glow, no line
    if(metal>.01||glint>0.&&far<1.){ vec3 seen=unkIrradiance(reflect(-V,N)); float hl=max(dot(N,normalize(unkLight+V)),0.), h2=hl*hl, h8=h2*h2; h8*=h8; float hs=h8*h8*h8; lit+=vec3(.42,.39,.36)*metal*(seen*1.05*ao+warm*hs*1.7*micro*sun*(1.-.75*far))+glint*(warm*h8*.8*micro*sun)*ao; }
    if(!cloth) lit+=warm*back*rimS*e2*e2*(1.-nv)*(iron||mail?.16+1.5*metal+.5*vS.y:.12)*mix(1.,.35,far)*ao; }
  if(solid<1.){ // while he is only half here: darker air inside a line of old gold
    bool soft=cloth&&m<16.; float rim=pow(1.-nv,2.2)*(soft?.62:1.), spec=pow(max(dot(N,normalize(unkLight+V)),0.),34.)*(soft?.15:.6), worn=vS.y*(soft?.3:1.); vec3 tone=gold*mix(vec3(1.),vec3(.86,1.,1.06),fract(sd*5.7)*.75);
    vec3 gb=(air*mix(.26,.16,back)*(.35+.65*ao)*(.8+.35*N.y)+gold*sun*sun*ao*.055)*(soft?.52:1.05)*(.80+.40*fract(sd*9.1));
    vec3 gl=tone*ao*(rim*(1.15*pow(sun,.8)+.46*back*smoothstep(-.027,.45,dot(N,unkSun)))+worn*.47*sun+far*sun*(.05+.27*g.g)*(paint?.25:1.)+spec*sun*(1.15+.3*far)*(.35+q.g))*(.76+.24*sin(unkTime*.5+sd*30.))*(1.+.3*rise)*mix(.75,1.15,uHost.x);
    body=mix(gb,body,solid); lit=mix(gl,lit,solid); a*=mix(mix(mix(.76,.90,far),.98,max(rim,1.-ao))*mix(.70,.98,uHost.x),1.,max(solid,vK.x*.7)); }
  float fog=unkFogAmount(cameraPosition,-V,t);
  gl_FragColor=vec4((mix(body,air,fog*mix(.75,1.,solid))+lit*(1.-fog*mix(.5,.85,solid)))*a,a); }`;

export interface Host { group: THREE.Group; count: number; u: { value: THREE.Vector4 }; update(v: View): void; warm(on: boolean): void; shown(): number; /** the man of the first rank who stands nearest to that heading, of that kind if one is named */ man(x: number, z: number, kind?: number): [number, number] }
export function createHost(phone = () => false, D = muster()): Host {
  const group = new THREE.Group(); group.name = 'host';
  const count = D.length / 8, FAR = MEN.map(m => m.shield ? 0 : m.cloak ? 1 : 2), u = W.uHost, uAnim = { value: anim() };
  const mk = (color: boolean) => new THREE.ShaderMaterial({ uniforms: { uNoise: W.uNoise, uAnim, uHost: u, uDepth: { value: color ? 0 : 1 } }, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: true, depthTest: true, depthFunc: THREE.LessEqualDepth, colorWrite: color, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, toneMapped: false });
  const mirrored: THREE.Mesh[] = [], pre = mk(false), col = mk(true), sets: { g: THREE.InstancedBufferGeometry; o: THREE.InstancedBufferAttribute; e: THREE.InstancedBufferAttribute; n: number }[] = [];
  for (let lod = 0; lod < 3; lod++) for (let kind = 0; kind < 6; kind++) { if (lod === 2 && kind > 2) continue; const src = lod === 2 ? dressed(distantRank((['shield', 'cloak', 'none'] as const)[kind], H.limbs, H.map)) : man(kind, lod), g = new THREE.InstancedBufferGeometry(); g.index = src.index; for (const k of ['position', 'normal', 'bone', 'surf']) g.setAttribute(k, src.getAttribute(k));
    const capN = [60, 320, count][lod], o = new THREE.InstancedBufferAttribute(new Float32Array(capN * 4), 4), e = new THREE.InstancedBufferAttribute(new Float32Array(capN * 4), 4); o.setUsage(THREE.DynamicDrawUsage); e.setUsage(THREE.DynamicDrawUsage); g.setAttribute('o', o); g.setAttribute('e', e); g.instanceCount = 0; sets.push({ g, o, e, n: 0 });
    for (const [m, order] of [[pre, 20], [col, 21]] as const) { if (lod && m === pre) continue; // the nearest men are glass: depth first, so nobody sees his own back through his chest
      const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = order; if (lod === 1) mirrored.push(q); group.add(q); } }
  let ver = -1, reach = -1, shown = 0, low = false, reflect = false;
  return { group, count, u, shown: () => shown, man(x, z, kind) { const l = Math.hypot(x, z) || 1; let b = 1e9, X = 0, Z = 0; for (let i = 0; i < D.length; i += 8) { if (Math.hypot(D[i], D[i + 2]) > HOST.first + 0.8 || kind !== undefined && D[i + 6] !== kind) continue; const d = Math.hypot(D[i] - x / l * HOST.first, D[i + 2] - z / l * HOST.first); if (d < b) { b = d; X = D[i]; Z = D[i + 2]; } } return [X, Z]; }, warm(on) { for (const s of sets) s.g.instanceCount = on ? Math.max(1, s.n) : s.n; },
    update(v) { const far = HOST.first + (HOST.last - HOST.first + 10) * Math.pow(u.value.x, 1.5) + 5; group.visible = u.value.x > 0.002; for (const m of mirrored) u.value.x > 0.5 ? m.layers.enable(1) : m.layers.disable(1); /* the water shows them only when all of them stand */ if (!group.visible || v.ver === ver && Math.abs(far - reach) < 0.5 && low === phone() && reflect === (u.value.x > .5)) return; low = phone(); reflect = u.value.x > .5; ver = v.ver; reach = far; for (const s of sets) s.n = 0; shown = 0; const f2 = (far + 0.5) ** 2;
      // Keep all the companies, but cap the detailed figures at the ring edge.
      let budget = low ? 120000 : 690000, remaining = low ? 399000 : 1199000;
      // The list is ordered by radius. Only overhead or exceptionally
      // wide views can exhaust the total, dropping the foggiest ranks first.
      for (let i = 0; i < D.length; i += 8) { const x = D[i], z = D[i + 2]; if (x * x + z * z > f2 || !v.sees(x, z, 1.4)) continue; const r2 = (x - v.x) ** 2 + (z - v.z) ** 2, d = r2 * (low ? Math.max(0.5, v.lens) : v.lens), lod = (low ? v.lens < 0.4 && r2 < 12.6 ** 2 : d < 12 ** 2) /* on a phone only through a long lens: one man, looked at */ ? 0 : d < (low ? 16 ** 2 : 27 ** 2) ? 1 : 2; let s = sets[lod * 6 + (lod === 2 ? FAR[D[i + 6]] : D[i + 6])]; const cost = s.g.index!.count / 3 * (lod === 0 || !low && u.value.x > .5 ? 2 : 1);
        if (lod < 2) {
          if (budget < cost || (s.n + 1) * 4 > s.o.array.length) s = sets[12 + FAR[D[i + 6]]];
          else budget -= cost;
        }
        remaining -= sets.indexOf(s) >= 12 ? s.g.index!.count / 3 : cost;
        if (remaining < 0) break;
        const q = s.n++ * 4; s.o.array[q] = x; s.o.array[q + 1] = D[i + 1]; s.o.array[q + 2] = z; s.o.array[q + 3] = D[i + 3]; s.e.array[q] = D[i + 4]; s.e.array[q + 1] = D[i + 5]; s.e.array[q + 2] = D[i + 6]; s.e.array[q + 3] = D[i + 7]; shown++; }
      for (const s of sets) { s.g.instanceCount = s.n; if (s.n) { s.o.needsUpdate = true; s.e.needsUpdate = true; } } } };
}
