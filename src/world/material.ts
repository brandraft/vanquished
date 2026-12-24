// One physically based material for every solid thing in the world. Surface kind, AO, edge wear and wind flex come per vertex,
// colour breakup from a single tiling noise texture, so everything shares two shader programs.
import * as THREE from 'three';
import '../render/shared.ts';
import { LAYOUT } from '../core/types.ts';
import { SURF, clamp, rng } from './kit.ts';
import { GLSL_HEIGHT, WATER, groundU } from './groundbake.ts';
import { GLSL_AIR, airU } from './air.ts';

export const W = {
  uWind: { value: 1 }, uGhost: { value: 0 }, uFire: { value: 0 }, /** the host: standing, kneel radius, centre x, z */ uHost: { value: new THREE.Vector4() },
  uNoise: { value: null as THREE.Texture | null }, uNoiseN: { value: null as THREE.Texture | null },
  uPalA: { value: [] as THREE.Vector4[] }, uPalB: { value: [] as THREE.Vector4[] }, uPalC: { value: [] as THREE.Vector4[] },
};
/** Every spear was some man's. When the host stands, most of the planted ones thin away and he is holding his again.
 *  `hash` picks which: the same number in JS (nothing may hang on a spear that leaves) and in the shader. */
export const SPEAR = { leaves: 0.93, hash: (x: number, z: number) => { const f = x * 7.31 + z * 3.17; return f - Math.floor(f); },
  glsl: `float hostKeeps(vec3 o){ float h=fract(o.x*7.31+o.z*3.17), g=smoothstep(.12,.9,uHost.x)*1.1; return h<.93?1.-smoothstep(h,h+.10,g):1.; }` };
const c = (hex: string, w: number) => { const k = new THREE.Color(hex); return new THREE.Vector4(k.r, k.g, k.b, w); };
{ // [base, roughness] [second tone, bump mm] [rubbed edge, metalness]
  const T: Record<number, [string, number, string, number, string, number]> = {
    [SURF.iron]: ['#393634', 0.52, '#3d261a', 0.5, '#8b867e', 0.9], [SURF.wood]: ['#39332c', 0.84, '#1b1713', 2.2, '#55514b', 0],
    [SURF.stone]: ['#5d5b58', 0.9, '#33352f', 40, '#87837b', 0], [SURF.bone]: ['#a39679', 0.7, '#5a4a36', 1, '#cbbf9f', 0],
    [SURF.rag]: ['#23272c', 0.95, '#101113', 1.0, '#41434a', 0], [SURF.redrag]: ['#46201a', 0.95, '#21110e', 1.4, '#5e382c', 0],
    [SURF.rope]: ['#6b5a40', 0.95, '#352a1d', 0.7, '#8d7a59', 0], [SURF.leather]: ['#22150f', 0.55, '#1c1511', 1, '#6a5240', 0],
    [SURF.gilt]: ['#8c6a34', 0.4, '#3a2a18', 1, '#d8b066', 0.9], [SURF.grass]: ['#453e28', 0.88, '#241f13', 0, '#5f5439', 0],
    [SURF.bark]: ['#3a332c', 0.92, '#1b1815', 7, '#5d5348', 0], [SURF.mud]: ['#2a231b', 0.82, '#15120e', 2.4, '#3a3026', 0],
    [SURF.steel]: ['#6b6a68', 0.33, '#4c3524', 0.8, '#b9b6ae', 0.95], [SURF.paint]: ['#30312f', 0.74, '#43211b', 1.2, '#463f36', 0.05],
    [SURF.canvas]: ['#29241f', 0.93, '#120e0b', 0.7, '#37322c', 0], [SURF.coal]: ['#0c0a09', 0.95, '#1a1512', 2.0, '#2a2320', 0], [SURF.ash]: ['#6a6052', 0.84, '#2a2119', 1.5, '#5e3418', 0], [SURF.cinder]: ['#5e5a55', 0.97, '#100d0b', 5, '#8f8a83', 0], [SURF.cobble]: ['#57534c', 0.88, '#2b2a24', 1.8, '#7d786e', 0],
  };
  for (let i = 0; i < 19; i++) { const t = T[i]; W.uPalA.value.push(c(t[0], t[1])); W.uPalB.value.push(c(t[2], t[3])); W.uPalC.value.push(c(t[4], t[5])); }
}

/** 256² tiling: R soft fbm, G fine grain/pits, B streaks along v, A cracks (cell edges) */
export function noiseMaps() {
  const N = 256, d = new Uint8Array(N * N * 4), R = rng(77);
  const lat = (p: number, q: number) => { const g = new Float32Array(p * q); for (let i = 0; i < g.length; i++) g[i] = R(); return (u: number, v: number) => { const x = u * p, y = v * q, xi = Math.floor(x), yi = Math.floor(y); let a = x - xi, b = y - yi; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i0 = xi % p, i1 = (xi + 1) % p, j0 = yi % q * p, j1 = (yi + 1) % q * p; return (g[j0 + i0] * (1 - a) + g[j0 + i1] * a) * (1 - b) + (g[j1 + i0] * (1 - a) + g[j1 + i1] * a) * b; }; };
  const f = [4, 8, 16, 32, 64].map(n => lat(n, n)), g = [32, 64, 128].map(n => lat(n, n)), s = [lat(24, 2), lat(48, 3), lat(96, 6)], K = 9, cell = Array.from({ length: K * K }, () => [R(), R()]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, k = (y * N + x) * 4; let a = 0, w = 0.5; for (const q of f) { a += w * q(u, v); w *= 0.52; }
    const b = g[0](u, v) * 0.35 + g[1](u, v) * 0.4 + g[2](u, v) * 0.35, st = s[0](u, v) * 0.4 + s[1](u, v) * 0.35 + s[2](u, v) * 0.25;
    const wu = (u + (a - 0.5) * 0.09 + 1) * K, wv = (v + (f[1](u, v) - 0.5) * 0.09 + 1) * K, cu = Math.floor(wu), cv = Math.floor(wv); let d1 = 9, d2 = 9;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = cell[((cv + j) % K) * K + (cu + i) % K], e = Math.hypot(cu + i + q[0] - wu, cv + j + q[1] - wv); if (e < d1) { d2 = d1; d1 = e; } else if (e < d2) d2 = e; }
    d[k] = clamp((a - 0.46) * 1.9 + 0.5, 0, 1) * 255; d[k + 1] = clamp((b - 0.5) * 1.6 + 0.5, 0, 1) * 255; d[k + 2] = clamp((st - 0.5) * 1.8 + 0.5, 0, 1) * 255; d[k + 3] = clamp((d2 - d1) * 2.2, 0, 1) * 255;
  }
  // slopes of R and of the mixed grain (G for even use, B streaks along u), so normals never come from screen-space differences
  const s2 = new Uint8Array(N * N * 4), at = (x: number, y: number, k: number) => d[(((y + N) % N) * N + (x + N) % N) * 4 + k];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4, q = (v: number) => clamp(v * 1.6 + 128, 0, 255); s2[o] = q(at(x + 1, y, 0) - at(x - 1, y, 0)); s2[o + 1] = q(at(x, y + 1, 0) - at(x, y - 1, 0)); s2[o + 2] = q(at(x + 1, y, 1) - at(x - 1, y, 1)); s2[o + 3] = q(at(x, y + 1, 1) - at(x, y - 1, 1)); }
  return { d, s2 };
}
export function noiseTexture({ d, s2 } = noiseMaps()): THREE.DataTexture {
  const N = Math.sqrt(d.length / 4);
  const mk = (a: Uint8Array<ArrayBuffer>) => { const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  W.uNoiseN.value = mk(s2); return W.uNoise.value = mk(d);
}

export const WIND = /* glsl */`
uniform float unkTime, uWind;
vec3 worldWind(vec3 p, float flex, float seed){ // gusts roll across the field from the left of the sun
  vec2 dir=vec2(.86,.5); float t=unkTime*(.7+.5*uWind); float along=dot(p.xz,dir);
  float g=.5+.5*sin(along*.13-t*1.1+sin(p.x*.07+t*.31)*1.7); g=mix(.35,1.,g*g)*uWind;
  float f=sin(t*5.1-along*2.3+seed*6.3+p.y*2.1)+.5*sin(t*9.7+p.y*5.3+seed*17.);
  float a=flex*flex; return vec3(dir.x*g*.42+f*.05*g*dir.y, -.16*g*g*flex, dir.y*g*.42-f*.10*g*dir.x)*a; }
`;
export function worldMaterial(o: { double?: boolean; thin?: boolean; glow?: boolean; translucent?: boolean } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ side: o.double ? THREE.DoubleSide : THREE.FrontSide, roughness: 1, metalness: 0, color: 0xffffff });
  m.defines = { ...m.defines, ...(o.thin ? { THIN: 1 } : {}), ...(o.glow ? { GLOW: 1 } : {}), ...(o.translucent ? { TRANS: 1 } : {}) };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, W, groundU, airU);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      #include <unk_sight>
      uniform vec4 unkView; attribute vec4 surf; attribute vec3 loc; varying vec3 vLoc,vWp; varying vec3 vS; flat varying float vMat; flat varying vec3 vI; varying float vG; uniform sampler2D uNoise; ${WIND}${GLSL_HEIGHT}
      #ifdef GLOW
      uniform vec4 uHost; ${SPEAR.glsl}
      #endif`)
      .replace('#include <project_vertex>', `
      #ifdef GLOW
        float keep=hostKeeps(instanceMatrix[3].xyz)*unkShaft(instanceMatrix[3].xyz,instanceMatrix[1].xyz,true);
        transformed.xz*=keep;
      #else
        float keep=1.;
      #endif
      #if defined(USE_INSTANCING) && !defined(GLOW) && !defined(TRANS)
        // Some spears were modelled together with the fallen man or
        // his gear. Clear that whole prop when the eye enters its row.
        vec3 prop=instanceMatrix[3].xyz;
        vec2 eyeGap=prop.xz-cameraPosition.xz;
        float r2=dot(eyeGap,eyeGap);
        if(unkSightP.w>0. && r2<25. && dot(prop.xz,prop.xz)>529. && (unkSightP.y<25. || prop.y>.55)) {
          float clear=unkShaft(prop,vec3(0.,1.,0.),true);
          transformed.y-=4.5*(1.-clear)*(1.-smoothstep(12.,25.,r2));
        }
      #endif
      vec4 wP=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        wP=instanceMatrix*wP; vec3 iO=instanceMatrix[3].xyz; vI=vec3(fract(sin(dot(iO.xz,vec2(12.99,78.23)))*43758.5),length(iO.xz),fract(iO.x*7.31+iO.z*3.17));
      #else
        vI=vec3(.5,99.,.5);
      #endif
      wP=modelMatrix*wP;
      #ifdef THIN
        { vec3 wn=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*vec3(normal.x,0.,normal.z)+1e-5); float ds=distance(cameraPosition,wP.xyz); float px=2.*ds*unkView.y/projectionMatrix[1][1]; wP.xyz+=wn*max(0.,max(ds*.00052-.012,px*.49-.017))*keep; }
      #endif
      #ifndef USE_INSTANCING
        // The locked boom may pass through the closed entrance from inside.
        // Ease the two wagons out of the main view before crossing them.
        if(unkSightP.w>0. && modelMatrix[3].z==25. && unkSightP.y<25.) wP.y-=6.*smoothstep(22.3,23.4,cameraPosition.z);
        // The two tied markers share a mesh with the fire, coals and
        // seat. Only compress the tall wood and cloth behind the bed.
        if(unkSightP.w>0. && modelMatrix[3].z==${LAYOUT.fire.z.toFixed(2)} && position.z<-.48 && position.y>.15) {
          vec3 marker=modelMatrix[3].xyz+vec3(.31,0.,-.88);
          float clear=unkShaft(marker,vec3(0.,1.,0.),true);
          wP.y-=(1.-clear)*(position.y-.15)*1.1;
        }
        // A fraction of a pixel of coverage for the bare tips of distant trees.
        if(surf.x==10.) wP.xyz+=mat3(modelMatrix)*normal*max(0.,distance(cameraPosition,wP.xyz)*unkView.y*(cameraPosition.y<0.?1.6:.66)/projectionMatrix[1][1]-.003); // below the water: the mirror's own, coarser pixels
      #endif
      if(surf.w>0.&&surf.x!=1.) wP.xyz+=worldWind(wP.xyz,surf.w/255.,vI.x)*keep;
      vLoc=loc; vWp=wP.xyz; 
      #ifdef GLOW
        vG=max(gLod(instanceMatrix[3].xz,1.),${WATER.toFixed(3)});
      #else
        vG=wP.y<3.5?max(gLod(wP.xz,2.),${WATER.toFixed(3)}):0.;
      #endif
      vS=surf.yzw/255.; vMat=surf.x;
      vec4 mvPosition=viewMatrix*wP; gl_Position=keep<.0001?vec4(2.,2.,2.,1.):projectionMatrix*mvPosition;`)
      .replace('#include <worldpos_vertex>', '#if defined(USE_ENVMAP)||defined(USE_SHADOWMAP)||NUM_SPOT_LIGHT_COORDS>0\n vec4 worldPosition=wP;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLoc,vWp; varying vec3 vS; flat varying float vMat; flat varying vec3 vI; varying float vG; ${GLSL_AIR} uniform sampler2D uNoise,uNoiseN; uniform vec4 uPalA[19],uPalB[19],uPalC[19]; uniform float uGhost,uFire,unkTime; uniform vec4 uHost;`)
      .replace('#include <color_fragment>', `
      int id=int(vMat+.5); vec4 pA=uPalA[id],pB=uPalB[id],pC=uPalC[id];
      vec3 dl1=dFdx(vLoc),dl2=dFdy(vLoc),ln=abs(cross(dl1,dl2)); vec3 q=vLoc+vI.x*3.7; vec2 uvw,gx,gy; float big=id==2?.055:1.;
      if(ln.y>ln.x&&ln.y>ln.z){ uvw=q.xz; gx=dl1.xz; gy=dl2.xz; } else if(ln.x>ln.z){ uvw=q.zy; gx=dl1.zy; gy=dl2.zy; } else { uvw=q.xy; gx=dl1.xy; gy=dl2.xy; }
      uvw*=big; gx*=big; gy*=big;
      bool ash=id==16; vec2 fB=ash?vec2(5.5,.8):vec2(4.2,3.1); vec4 nA=textureGrad(uNoise,uvw*.9,gx*.9,gy*.9), nB=textureGrad(uNoise,uvw*fB,gx*fB,gy*fB);
      if(vI.y>98.&&id!=2){ float fr=smoothstep(14.,40.,distance(cameraPosition,vWp)); if(fr>0.){ vec4 nC=textureGrad(uNoise,uvw*.071+.37,gx*.071,gy*.071); nA=mix(nA,vec4(nC.r*.8+nA.r*.2,mix(nA.gb,vec2(.5),.6),nA.a),fr); nB=mix(nB,vec4(.5,.5,nB.b,nB.a),fr*.7); } } // big things far off: weathering as wide as the thing, not the 1 m tile again and again
      bool woody=id==1||id==10||ash; bool metal=pC.w>.5;
      float hgt=woody?nB.b*.8+nA.b*.3:id==2?nA.r*.7+nB.r*.35-smoothstep(.12,.0,nA.a)*.5:metal?nB.g*.25+nA.r*.35+.2:nB.g*.7+nA.r*.3;
      float aoV=vS.x; bool burnt=id==15; float cav=clamp((nA.r-.5)*(metal?1.0:1.5)+(nB.r-.5)*(metal?.30:.8)+(1.-aoV)*.9+.12-(vS.y-.35)*.7,0.,1.);
      float rust=metal?smoothstep(.02,.80,cav*.8+.06):smoothstep(.22,.62,cav); if(id==9) rust=smoothstep(.75,.15,vS.y+(texture2D(uNoise,vLoc.xy*vec2(9.,.7)).b-.5)*.5)*.9; // a leaf changes colour along its length, never in spots
     
      vec3 alb=mix(pA.rgb,pB.rgb,rust); float edge=metal?smoothstep(.62,1.02,vS.y+(nA.r-.5)*.35+(nB.g-.5)*.12)*(1.-rust*.5):smoothstep(.55,1.,vS.y+(nB.g-.5)*.7)*(1.-rust*.6); if(burnt){ rust=0.; edge=smoothstep(.62,.8,nB.r+nA.g*.3-.1)*.5; } alb=mix(alb,pC.rgb,edge*(woody?.8:metal?.42:.75));
      alb*=.62+.7*hgt; alb*=mix(.72,1.22,vI.z);
      float rgh=pA.w, met=pC.w;
      if(metal){ met*=1.-rust*.85; rgh=mix(rgh+(nB.g-.5)*.12,.86,rust); rgh=mix(rgh,.3,edge*.7); }
      // marsh line: silt and wet darkening just above the water, moss on what faces the sky
      float wl=vWp.y-vG; float wet=1.-smoothstep(.05,.42,wl+(nA.r-.5)*.35); vec2 dent=vec2(0.); 
      if(ash){ // riven ash, a long time in the weather: silver where the sun reached it, black where the marsh did
        vec4 nC=textureGrad(uNoise,uvw*vec2(1.7,.42)+.37,gx*vec2(1.7,.42),gy*vec2(1.7,.42)); float dry=smoothstep(.3,.7,nA.r+vI.z*.3-.15);
        float grain=nB.b; { float kc=floor(q.y/.55), kh=fract(sin(kc*91.7+vI.x*13.)*437.5), ku=vLoc.x-(.008+.045*kh), kv=q.y-(kc+.2+.6*fract(kh*7.3))*.55; if(kh>.35) uvw.x+=sign(ku)*.0075*exp(-abs(ku)/.016)*exp(-kv*kv/.0016)*(1.-smoothstep(3.,6.,length(cameraPosition-vWp))); } { float dc=length(cameraPosition-vWp); if(dc<5.){ float fine=textureGrad(uNoise,uvw*vec2(8.5,.75)+nA.rg*.05,gx*vec2(8.5,.75),gy*vec2(8.5,.75)).b; float worn=smoothstep(.42,.60,nA.g*.6+nC.b*.4); grain=mix(grain,clamp(mix(mix(fine,smoothstep(.36,.50,fine),.65)*.80+nB.b*.28,.50+.14*nB.b+.16*smoothstep(.40,.50,fine),worn*.45),0.,1.),1.-smoothstep(2.5,5.,dc)); } } alb=mix(vec3(.105,.074,.046),mix(pA.rgb*mix(mix(vec3(.30,.25,.21),vec3(.66,.63,.60),smoothstep(.0,.35,fract(vI.x*7.7))),vec3(1.06,.96,.80),smoothstep(.45,1.,fract(vI.x*7.7))),vec3(.165,.152,.132)*mix(.75,1.1,vI.x),dry*.6*smoothstep(.10,.45,fract(vI.x*7.7))),.35+.65*smoothstep(.15,.9,wl+nA.g*.4)); alb*=mix(.36+1.08*grain,.60+.66*grain,smoothstep(.35,.75,fract(vI.x*13.3))); alb=mix(alb,alb*mix(vec3(1.12,.84,.62),vec3(.80,.92,1.02),step(.5,fract(vI.x*29.7))),.75*smoothstep(.25,.7,fract(vI.x*17.9))); alb*=mix(1.,.62+.76*smoothstep(.30,.70,textureGrad(uNoise,uvw*vec2(1.1,.9)+vI.xz,gx*1.1,gy*.9).r),.8); 
        float chk=max((1.-smoothstep(.018,.075,abs(nC.b-.46)))*smoothstep(.40,.58,nA.r+nA.g*.3-.12),smoothstep(.74,.84,nC.b+(nB.g-.5)*.10)); alb*=1.-.75*chk; dent.x=chk; // drying checks follow the grain
        float kc=floor(q.y/.55), kh=fract(sin(kc*91.7+vI.x*13.)*437.5), ku=vLoc.x-(.008+.045*kh), kv=q.y-(kc+.2+.6*fract(kh*7.3))*.55; float ke=length(vec2(ku/.0075,kv/.013))+(nB.r-.5)*.5; if(kh>.35){ alb=mix(alb,vec3(.030,.018,.010),smoothstep(1.15,.55,ke)*.9); alb*=1.-.35*smoothstep(.35,.0,abs(ke-1.4)); } 
        float run=vS.y*smoothstep(.42,.75,nC.b*.55+nB.b*.35+vS.y*.35); alb=mix(alb,vec3(.115,.040,.012)*(.5+.8*grain),run*.85); // rust weeps down from the socket
        rgh=mix(.92,.70,grain); float mossy=smoothstep(.52,.74,nA.r*.6+nB.g*.4+.16*(1.-smoothstep(.1,1.5,wl)))*smoothstep(-.1,.8,(normalize(vNormal)*mat3(viewMatrix)).z)*smoothstep(2.6,.3,wl); alb=mix(alb,vec3(.030,.034,.014)*(.5+nB.g),mossy*.5); rgh=mix(rgh,.95,mossy);
        float n0=(nA.r-.5)*.16+(nB.r-.5)*.10+(vI.x-.5)*.05+(nB.b-.5)*.09; float rot=1.-smoothstep(.060,.200,wl+n0+(nC.b-.5)*.24+(grain-.5)*.05); float tide=smoothstep(.08,.13,wl+n0)*(1.-smoothstep(.17,.32,wl+n0*2.2)); float spl=smoothstep(.60,.72,nB.r*.55+textureGrad(uNoise,uvw*vec2(9.,7.),gx*9.,gy*7.).r*.45+.30*(1.-smoothstep(.08,.75,wl))-.14)*(1.-smoothstep(.25,.95,wl));
        alb=mix(alb,vec3(.052,.043,.032)*(.6+.7*nB.g),max(tide*.80,spl*.85)); rgh=mix(rgh,.88,tide); { float cl=(1.-smoothstep(.030,.070+.34*nA.g*nA.g*nB.r+.05*sin(uvw.x*70.+vI.x*20.)*nA.r,wl))*smoothstep(.30,.42,nC.b*.30+nB.r*.35+nA.g*.45+.25*(1.-smoothstep(.0,.05,wl))); cl*=smoothstep(.010,.030,vG-.045); rot=max(rot,.94*(1.-smoothstep(.018,.075,wl+n0*.30+(grain-.5)*.03))); alb=mix(alb,vec3(.0085,.0070,.0055)*(.6+.8*grain),rot*(1.-cl)); alb=mix(alb,mix(vec3(.019,.0142,.0098),vec3(.048,.038,.027),smoothstep(.04,.17,wl))*(.55+.9*nB.g),cl); rgh=mix(rgh,mix(.45,.93,smoothstep(.02,.10,wl)),cl); dent.y=cl; } // clay that came up with the wood and dried there
        rgh=mix(rgh,mix(.80,.52,grain),rot); alb*=mix(.55,1.,smoothstep(-.01,.05,wl)); wet=0.; aoV*=mix(.45,1.,smoothstep(-.005,.055,wl)); }
      #ifndef TRANS
      if(ash) {} else if(id!=2) { bool cloth=id==4||id==5||id==14||id==7; float silt=wet*(metal?smoothstep(.15,1.05,nA.r*.8+wet*.45):smoothstep(.35,.7,nB.r+wet*.25)); if(cloth) silt=smoothstep(.50,.80,nA.r*.7+nB.r*.3+.42*(1.-smoothstep(.0,.16,wl))-.10)*(1.-smoothstep(.10,.55,wl))*.9; alb=mix(alb*mix(1.,.42,wet),vec3(.018,.0145,.011),silt*.8); rgh=mix(rgh,id==11?.80:id==4||id==5||id==6||id==14?.74:.34,wet*(1.-silt)*.8); met*=1.-silt; }
      else { float st=1.-smoothstep(0.,4.,vWp.y+(nA.r-.5)*3.); alb*=mix(1.,.4,st); }
      if(id==1||id==13){ // it stood in the flood: black where the water still climbs in the grain, grey where the wind dried it, streaked by every rain since
        float y=vWp.y-vG, run=textureGrad(uNoise,vec2(uvw.x*1.3+vI.x*5.,uvw.y*.13),gx*vec2(1.3,.13),gy*vec2(1.3,.13)).b; float soak=1.-smoothstep(.25,2.3,y+(run-.5)*1.5+(nA.r-.5)*.7);
        alb=mix(alb,vec3(dot(alb,vec3(.35,.45,.2)))*vec3(1.03,1.,.95),.55*(1.-soak)); alb*=mix(1.,.62,soak)*mix(.50,.96,smoothstep(.28,.66,run));
        float tide=1.-smoothstep(.38,.62,y+(run-.5)*.9+(nA.r-.5)*.35); alb=mix(alb,vec3(.026,.0215,.0155)*(.5+nB.g),tide*.72); rgh=mix(rgh,.80,tide*.6); } // how high the mud stood
      #endif
      diffuseColor.rgb=alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(rgh,.14,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=met;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 sx=dFdx(vWp),sy=dFdy(vWp); float dist=length(cameraPosition-vWp); vec3 vn=normal*mat3(viewMatrix); vec3 r1=cross(sy,vn),r2=cross(vn,sx); float det=dot(sx,r1); float amp=pB.w*.001*(1.-smoothstep(id==2?200.:9.,id==2?400.:24.,dist));
        vec2 gA=(texture2D(uNoiseN,uvw*.9).rg-.5)*.9, gB=(texture2D(uNoiseN,uvw*fB).ba-.5)*fB; if(woody){ gA*=.1; vec2 u0=uvw*fB; gB=vec2((textureGrad(uNoise,u0+vec2(.02,0.),gx*fB,gy*fB).b-textureGrad(uNoise,u0-vec2(.02,0.),gx*fB,gy*fB).b)*fB.x*.12,gB.y*.05); if(ash){ float fw=uvw.x/.0135+.35*sin(uvw.y*3.)+nA.r*.6; float fi=floor(fw), cy=q.y/.19+fract(sin(fi*12.9+vI.x*31.)*43.7)*5., ci=floor(cy), hh=fract(sin(fi*91.3+ci*47.1+vI.x*9.)*4375.5), nr=1.-smoothstep(2.5,6.,dist); gB.x+=((fract(fw)-.5)*mix(2.6,4.4,nr)+(hh-.5)*1.9*nr)*(1.-dent.x); gB.y+=nr*(hh*1.6*smoothstep(.86,1.,fract(cy))-.5*smoothstep(.12,.0,fract(cy))); } } vec2 gg=(gA*.5+gB*.5)*200.; // height units per uv unit
        vec3 gr=sign(det)*(dot(gg,gx)*r1+dot(gg,gy)*r2); vec3 bn=abs(det)*vn-gr*amp; normal=normalize((viewMatrix*vec4(bn,0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #ifdef TRANS
        #if NUM_DIR_LIGHTS>0
        { vec3 L=directionalLights[0].direction; float th=pow(clamp(dot(-geometryViewDir,L)*.5+.5,0.,1.),5.); reflectedLight.directDiffuse+=directLight.color*max(-dot(normal,L),0.)*diffuseColor.rgb*vec3(1.1,.92,.55)*(.06+.62*th)*(.25+.75*vS.z)*aoV*RECIPROCAL_PI; }
        #endif
      #else
        #if NUM_DIR_LIGHTS>0
        if(id==4||id==5||id==14){ vec3 L=directionalLights[0].direction; float th=pow(clamp(dot(-geometryViewDir,L)*.5+.5,0.,1.),4.); reflectedLight.directDiffuse+=directLight.color*max(-dot(normal,L),0.)*diffuseColor.rgb*th*.5*RECIPROCAL_PI; }
        #endif
      #endif
      if(id==1||id==13){ float k=mix(.30,1.,smoothstep(8.,2.,length(cameraPosition-vWp))); reflectedLight.directSpecular*=k; } // weathered grain is all pores: from afar it has no sheen, only its colour
      if(id==1){ float open=1.-vS.z; reflectedLight.directDiffuse*=open; reflectedLight.directSpecular*=open; } // what the piece keeps from itself, beyond the shadow maps
      float aoT=aoV*mix(.7,1.,hgt); reflectedLight.indirectDiffuse*=aoT; reflectedLight.indirectSpecular*=aoT*aoT; reflectedLight.directSpecular*=mix(.35,1.,aoV); if(ash){ float soak=smoothstep(.035,.012,max(diffuseColor.r,.0)); reflectedLight.directSpecular*=1.-.65*soak; reflectedLight.indirectSpecular*=1.-.6*soak; }
      if(id==15&&vS.y>.02){ float hot=smoothstep(.30,.80,nB.r*.75+vS.y*.42-.10+.10*sin(unkTime*1.3+nA.r*20.)); totalEmissiveRadiance+=mix(vec3(1.5,.12,.01),vec3(4.2,1.25,.22),hot*hot)*uFire*hot*smoothstep(.02,.35,vS.y); }
      #ifdef GLOW
      { float give=mix(1.,.12,smoothstep(0.,1.,uHost.x)); reflectedLight.directDiffuse*=give; reflectedLight.directSpecular*=give; } // when the host stands, the light leaves the spears and goes into the men
      if(uGhost>.001){ float ph=fract(vLoc.y*.16-unkTime*.22+vI.x); float run=smoothstep(.0,.55,ph)*smoothstep(1.,.86,ph); float ln2=smoothstep(.62,.80,nA.b+.12*(nB.b-.5)); float on=step(.62,vI.z)*smoothstep(46.,26.,vI.y);
        totalEmissiveRadiance+=vec3(1.,.52,.15)*uGhost*on*run*ln2*.9*smoothstep(.1,1.2,vWp.y)*1.15; }
      #endif`);
    // the same air as over the reeds: it lies on the water and thickens with the distance
    s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `{ vec3 dv=vWp-cameraPosition; float dd=length(dv); dv/=dd; gl_FragColor.rgb=mix(gl_FragColor.rgb,unkFogColor(dv),airOver(vWp,dv,dd)); }`);
  };
  const key = JSON.stringify(m.defines); m.customProgramCacheKey = () => 'world8' + key;
  return m;
}
