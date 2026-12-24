// Draws a simulated grid as a smooth cloth: the vertex shader evaluates a cubic B-spline over the particles, ribbon by ribbon,
// so folds are round and lit exactly however coarse the simulation is.
import * as THREE from 'three';
import type { Panel } from './panels.ts';
import { paint, weaveTexture } from './texture.ts';

/** grid patches; cells cut by a tear become two half cells that belong to different ribbons */
export function buildGeometry({ def, look }: Panel) {
  const { nx, ny, tears, ends } = def, [sx0, sy] = look.sub, sx = sx0 % 2 ? sx0 + 1 : sx0, cut = new Map(tears), P: number[] = [], B: number[] = [], I: number[] = [], seen = new Map<string, number>();
  const range = (c: number, y: number) => { let a = c, b = c; while (a > 0 && !(cut.has(a - 1) && y > cut.get(a - 1)! + 1e-6)) a--; while (b < nx - 1 && !(cut.has(b) && y > cut.get(b)! + 1e-6)) b++; return [a, b]; };
  const vert = (x: number, y: number, owner: number) => { const [a, b] = range(owner, y), k = `${x.toFixed(3)},${y.toFixed(3)},${a},${b}`; let i = seen.get(k); if (i === undefined) { seen.set(k, i = P.length / 3); P.push(x, y, 0); B.push(a, b, ends[owner]); } return i; };
  const quads = (x0: number, x1: number, n: number, j: number, owner: number) => { for (let q = 0; q < sy; q++) for (let k = 0; k < n; k++) { const xa = x0 + (x1 - x0) * k / n, xb = x0 + (x1 - x0) * (k + 1) / n, ya = j + q / sy, yb = j + (q + 1) / sy, a = vert(xa, ya, owner), b = vert(xb, ya, owner), c = vert(xb, yb, owner), d = vert(xa, yb, owner); I.push(a, b, c, a, c, d); } };
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
    const t = cut.get(i); if (t !== undefined && j >= t) { if (j < ends[i]) quads(i, i + 0.5, sx / 2, j, i); if (j < ends[i + 1]) quads(i + 0.5, i + 1, sx / 2, j, i + 1); } else if (j < Math.max(ends[i], ends[i + 1])) quads(i, i + 1, sx, j, i);
  }
  // The normal attribute used to be empty. Store the slope of each
  // pressed pleat in it, and the height in the unused Z coordinate.
  // The simulation only has to carry the large folds.
  const slopes = new Int8Array(P.length);
  if (look.fold) {
    const h = look.fold, e = .002;
    const pack = (a: number) => Math.max(-127, Math.min(127, Math.round(a * 1024)));
    for (let k = 0; k < P.length; k += 3) {
      const u = P[k] / (nx-1), v = P[k+1] / (ny-1);
      // Keep relief shallow enough that it cannot curl over the main pleat.
      const lift = h(u,v);
      P[k+2] = (.43 + .30*Math.max(0, v-.45))*lift;
      // The lips of a pressed fold shade its valley. Two samples of
      // the paper pattern also catch oblique pleats under the yoke.
      const valley = Math.max(0, h(u-.065,v) + h(u+.065,v) - 2*lift);
      slopes[k+2] = Math.round(127 * (1 - Math.min(.59, 10*valley)));
      slopes[k] = pack((h(u+e,v)-h(u-e,v))/(2*e*(nx-1)));
      slopes[k+1] = pack((h(u,v+e)-h(u,v-e))/(2*e*(ny-1)));
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('ck', new THREE.BufferAttribute(new Uint8Array(B), 3)); g.setAttribute('normal', new THREE.BufferAttribute(slopes, 3)); g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3); return g;
}

const VERT = /* glsl */`
attribute vec3 ck; uniform highp sampler2D ckPos; uniform vec2 ckN1; varying vec4 vCk; varying vec3 vCkT, vCkB, vCkW;
vec3 ckP, ckU, ckV;
vec4 ckW(float f){ float g=1.-f; return vec4(g*g*g,3.*f*f*f-6.*f*f+4.,3.*g*g*g-6.*g*g+4.,f*f*f)/6.; }
vec4 ckD(float f){ float g=1.-f; return vec4(-g*g,3.*f*f-4.*f,-3.*g*g+4.*g,f*f)*.5; }
void ckRow(int j, int i, vec4 w, vec4 d, out vec3 p, out vec3 u){
  vec3 a=texelFetch(ckPos,ivec2(max(i-1,int(ck.x)),j),0).xyz, b=texelFetch(ckPos,ivec2(i,j),0).xyz, c=texelFetch(ckPos,ivec2(i+1,j),0).xyz, e=texelFetch(ckPos,ivec2(min(i+2,int(ck.y)),j),0).xyz;
  if(i-1<int(ck.x)) a=2.*b-c; if(i+2>int(ck.y)) e=2.*c-b;
  p=a*w.x+b*w.y+c*w.z+e*w.w; u=a*d.x+b*d.y+c*d.z+e*d.w; }
void ckEval(){
  float x=clamp(position.x,ck.x,ck.y), y=min(position.y,ck.z); int i=int(clamp(floor(x),ck.x,ck.y-1.)), j=int(clamp(floor(y),0.,ck.z-1.)); float fx=x-float(i), fy=y-float(j);
  vec4 wx=ckW(fx), dx=ckD(fx), wy=ckW(fy), dy=ckD(fy); vec3 p0,p1,p2,p3,u0,u1,u2,u3; int e=int(ck.z);
  ckRow(j,i,wx,dx,p1,u1); ckRow(j+1,i,wx,dx,p2,u2);
  if(j>0) ckRow(j-1,i,wx,dx,p0,u0); else { p0=2.*p1-p2; u0=2.*u1-u2; }
  if(j+2<=e) ckRow(j+2,i,wx,dx,p3,u3); else { p3=2.*p2-p1; u3=2.*u2-u1; }
  ckP=p0*wy.x+p1*wy.y+p2*wy.z+p3*wy.w; ckU=u0*wy.x+u1*wy.y+u2*wy.z+u3*wy.w; ckV=p0*dy.x+p1*dy.y+p2*dy.z+p3*dy.w; ckP+=ckU*(position.x-x);
  vCk=vec4(position.xy*ckN1,length(ckU),length(ckV)); vCkW=ckP; }
`;
const FRAG = /* glsl */`
varying vec4 vCk; varying vec3 vCkW; uniform sampler2D ckMask, ckNrm; uniform float ckDis;
#include <unk_noise>
float ckBurn; vec4 ckM;
void ckCut(){ vec2 uv=vec2(vCk.x,1.-vCk.y); ckM=texture2D(ckMask,uv); ckBurn=0.;
  if(ckDis>0.){ float n=unkFbm2(vCk.xy*vec2(5.,8.))*.62+unkN2(vCk.xy*vec2(130.,190.))*.14+(1.-vCk.y)*.32; float k=n-ckDis*1.12; if(k<0.) discard; ckBurn=exp(-k*34.); } }
`;
export interface ClothMaterial extends THREE.MeshStandardMaterial { u: Record<string, { value: any }> }
export function clothMaterial(r: THREE.WebGLRenderer, panel: Panel, pos: THREE.Texture): { mat: ClothMaterial; depth: THREE.MeshDepthMaterial; distance: THREE.MeshDistanceMaterial } {
  const { def, look } = panel, t = paint(r, panel), u = { ckPos: { value: pos }, ckN1: { value: new THREE.Vector2(1 / (def.nx - 1), 1 / (def.ny - 1)) }, ckMask: { value: t.mask }, ckNrm: { value: t.nrm }, ckWeave: { value: weaveTexture(r) }, ckDis: { value: 0 },
    ckSize: { value: new THREE.Vector4(look.w, look.h, look.w / (def.nx - 1), look.h / (def.ny - 1)) }, ckDye: { value: new THREE.Vector3(...look.dye) }, ckDye2: { value: new THREE.Vector3(...look.dye2) }, ckGlow: { value: new THREE.Vector3(...look.glow) }, ckTr: { value: look.trans }, ckHem: { value: look.hem ?? 1 }, ckMatte: { value: (look.hem ?? 1) < 1 ? look.matte ?? 0.89 : 0 }, ckWet: { value: look.wet }, ckOff: { value: look.emblem ? 0.085 : 0.02 } };
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.92, metalness: 0, alphaToCoverage: true }) as ClothMaterial; mat.u = u;
  // Use precisely the same displaced surface in colour and shadow.
  const vertex = look.fold ? VERT.replace('vCk=vec4', `
    vec3 area=cross(ckU,ckV);
    vec3 face=area*inversesqrt(max(dot(area,area),1.e-10));
    ckP+=face*position.z;
    ckU+=face*(normal.x/1280.);
    ckV+=face*(normal.y/1280.);
    vCk=vec4`) : VERT;
  const exposure = look.fold ? 'varying float ckExposure;' : '';
  if (look.fold) mat.defines = { ...mat.defines, UNK_CLOAK: '' };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 unkLight; uniform float ckOff;\n' + exposure + vertex)
      .replace('#include <beginnormal_vertex>', (look.fold ? 'ckExposure=normal.z/127.;' : '') + 'ckEval(); vec3 objectNormal=normalize(cross(ckU,ckV)); vCkT=(viewMatrix*vec4(ckU,0.)).xyz; vCkB=(viewMatrix*vec4(ckV,0.)).xyz;').replace('#include <begin_vertex>', 'vec3 transformed=ckP;')
      // look for occluders from a point a hand's width toward the light: the cloth never shadows itself, but folds, poles and bodies behind it show through
      .replace('#include <shadowmap_vertex>', '#include <shadowmap_vertex>\n#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0\n vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(ckP+unkLight*ckOff,1.);\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + exposure + FRAG + /* glsl */`
      varying vec3 vCkT, vCkB; uniform sampler2D ckWeave; uniform vec4 ckSize; uniform vec3 ckDye, ckDye2, ckGlow; uniform float ckTr, ckWet, ckHem, ckMatte; float ckThin, ckWt, ckHm; vec3 ckG;`)
      .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n#include <unk_sky>')
      .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
      void RE_Direct_Cloth( const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight o ){
        RE_Direct_Physical(l,p,n,v,cn,m,o); float b=dot(-n,l.direction); float through=clamp(b*1.05,0.,1.); through=through*through*1.15+.02; float f=clamp(dot(-v,l.direction),0.,1.); f*=f; f*=f;
        o.directDiffuse+=l.color*ckG*ckThin*through*(.055+.30*f)*RECIPROCAL_PI; }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Cloth`)
      .replace('#include <alphatest_fragment>', /* glsl */`ckCut(); { float w=${look.fold ? 'max(1.28*fwidth(ckM.a),.020)' : 'max(fwidth(ckM.a),.004)'}; float a=clamp((ckM.a-.5)/w+.5,0.,1.); if(a<.05) discard; diffuseColor.a=a; }
        vec2 ckm=vCk.xy*ckSize.xy; vec3 ckw=texture2D(ckWeave,ckm/.062).rgb; vec3 cn=texture2D(ckNrm,vec2(vCk.x,1.-vCk.y)).rgb;
        ckWt=max(smoothstep(ckWet,ckWet*.35,(1.-vCk.y)*ckSize.y+(ckM.g-.5)*.3),smoothstep(.22,.06,vCkW.y));
        float st=ckM.g; vec3 dye=mix(ckDye2,ckDye,smoothstep(.12,.66,st)); dye=mix(dye,vec3(dot(dye,vec3(.5,.35,.15)))*vec3(1.35,1.05,.85)+vec3(.012,.007,.005),smoothstep(.55,.95,st)*.38); dye=mix(vec3(.0125,.0095,.0075),dye,smoothstep(.02,.40,st)*.8+.2);
        dye*=.62+.55*ckw.z; dye=mix(dye,vec3(.27,.235,.165)*(.42+.6*st),ckM.r*.86); dye*=mix(1.,.60,(1.-cn.b)*.7); dye*=mix(1.,.42,ckWt); ckHm=mix(1.,ckHem,clamp((vCk.y-.26)/.74,0.,1.)); dye*=ckHm; diffuseColor.rgb=dye${look.fold ? '*ckExposure' : ''};`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(mix(.96,.72,ckM.r),.56,ckWt*.85),.98-.075*ckWt,ckMatte);')
      .replace('#include <normal_fragment_maps>', /* glsl */`{ vec3 N0=normal, T=normalize(vCkT-N0*dot(vCkT,N0)), B=normalize(vCkB-N0*dot(vCkB,N0)); vec2 sq=vCk.zw/ckSize.zw; // < 1 where the weave is pushed together: it wrinkles there
          float slack=clamp((1.-min(sq.x,sq.y))*3.2,0.,1.2); vec2 g=(cn.xy-.5)/.9*(.85+1.5*slack)+(ckw.xy-.5)*.34; normal=normalize(N0-faceDirection*(T*g.x+B*g.y)); }
        { float nv=max(abs(dot(normalize(vNormal),normalize(vViewPosition))),.16); float dens=ckM.b*3.6*(1.35-.6*ckM.g)*mix(1.,.78,1./(1.+nv*3.)); ckThin=ckTr*exp(-dens*(.45+.55/nv*.62))*mix(1.,.62,ckWt)*(.80+.35*ckw.z)*1.55; ckG=ckHm*mix(ckGlow,ckGlow*vec3(1.,1.9,2.1),clamp((.42-ckM.b)*1.6,0.,1.)); ckG*=mix(vec3(1.),vec3(.95,.72,.55),ckM.r*.5); }`)
      .replace('#include <opaque_fragment>', /* glsl */`{
          // Only diffuse sky from the reverse hemisphere can pass through.
          outgoingLight+=unkIrradiance(-normal*mat3(viewMatrix))*ckG*ckThin*.14;
          outgoingLight=outgoingLight*(1.-.75*ckBurn)+vec3(1.,.55,.16)*ckBurn*ckBurn*.7; }\n#include <opaque_fragment>`);
  };
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  // Both sun and fire must see the simulated folds and the same holes.
  const distance = new THREE.MeshDistanceMaterial({ side: THREE.DoubleSide });
  if (look.fold) depth.defines = distance.defines = { ...depth.defines, UNK_CLOAK: '' };
  distance.onBeforeCompile = depth.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + vertex.replace(', vCkT, vCkB', '').replace('varying vec3 vCkT, vCkB, vCkW;', 'varying vec3 vCkW;')).replace('#include <begin_vertex>', 'ckEval(); vec3 transformed=ckP;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG).replace('#include <alphatest_fragment>', 'ckCut(); if(ckM.a<.5) discard;'); };
  return { mat, depth, distance };
}
