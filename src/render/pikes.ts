import * as THREE from 'three';
import { GLSL_AIR, airU } from '../world/air.ts';
import { GLSL_BLOW, GLSL_GUST, windU } from '../world/wind.ts';

/** What a planted weapon still is at twenty metres: a three-sided shaft and the outline of its head, true to size. y is stretched per instance
 *  to the length of the weapon, so heads are given in parts of `len`. part: 0 wood, 1 iron, 2 cloth */
export function farShaft(kin: 'pike' | 'spear' | 'bill' | 'broken' | 'rag', len: number): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], q: number[] = [], ix: number[] = [], v = (x: number, y: number, z: number, nx: number, nz: number, part: number) => { p.push(x, y / len, z); n.push(nx, 0, nz); q.push(part); return p.length / 3 - 1; };
  const top = len - (kin === 'broken' ? 0 : kin === 'bill' ? 0.30 : 0.28); for (let i = 0; i < 3; i++) { const a = i / 3 * 6.2832, b = (i + 1) / 3 * 6.2832, m = (a + b) / 2, r0 = 0.021, r1 = kin === 'broken' ? 0.019 : 0.015, slant = kin === 'broken' ? [0, -0.05, -0.17] : [0, 0, 0]; const A = v(Math.cos(a) * r0, -0.35, Math.sin(a) * r0, Math.cos(m), Math.sin(m), 0), B = v(Math.cos(b) * r0, -0.35, Math.sin(b) * r0, Math.cos(m), Math.sin(m), 0), C = v(Math.cos(a) * r1, top + slant[i], Math.sin(a) * r1, Math.cos(m), Math.sin(m), 0), D = v(Math.cos(b) * r1, top + slant[(i + 1) % 3], Math.sin(b) * r1, Math.cos(m), Math.sin(m), 0); ix.push(A, C, B, B, C, D); }
  const flat = (o: [number, number][], part: number, z = 0) => { for (const s of [1, -1]) { const b = p.length / 3; for (const [x, y] of o) v(x, y, z, 0, s, part); for (let i = 1; i < o.length - 1; i++) s > 0 ? ix.push(b, b + i, b + i + 1) : ix.push(b, b + i + 1, b + i); } };
  if (kin === 'pike' || kin === 'rag') flat([[0, top - 0.02], [0.021, top + 0.07], [0, len], [-0.021, top + 0.07]], 1);
  if (kin === 'spear') { flat([[0, top - 0.06], [0.036, top + 0.07], [0, len], [-0.036, top + 0.07]], 1); flat([[-0.065, top - 0.055], [0, top - 0.085], [0.065, top - 0.055], [0, top - 0.05]], 1); }
  if (kin === 'bill') { flat([[0.012, top - 0.24], [0.135, top - 0.27], [0.165, top - 0.12], [0.12, top + 0.02], [0.012, top - 0.02]], 1); flat([[-0.012, top - 0.16], [-0.012, top - 0.06], [-0.115, top - 0.17]], 1); flat([[-0.014, top - 0.04], [0.014, top - 0.04], [0, len]], 1); }
  if (kin === 'rag') { const b = p.length / 3; for (let k = 0; k < 4; k++) for (const s of [0, 1]) v(0.02 + s * (0.20 - 0.035 * k), top - 0.10 - k * 0.20 + s * 0.05, 0.01, 0, 1, 2); for (let k = 0; k < 3; k++) { const a = b + k * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3)); g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(q), 1)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(ix), 1)); return g;
}

// Beyond the detailed wall a shaft covers about one pixel. Interpolate
// lighting across its three faces, keeping fog and the gold pulse in world
// space. A leaf still catches light as the eye moves past its polished edge.
export function distantPikes(keep: string, host: { value: THREE.Vector4 }, ghost: { value: number }) {
  // A multisampled pixel can hit only the edge of a blade. Interpolating at
  // the pixel centre extrapolates beyond the triangle, turning fog into
  // isolated white or negative colours. Sample inside the covered area.
  return new THREE.ShaderMaterial({
    uniforms: { uHost: host, uGhost: ghost, ...windU, ...airU },
    vertexShader: `
      ${GLSL_AIR}${GLSL_GUST}
      uniform vec4 uHost; uniform float unkTime;
      uniform vec3 unkLight;
      uniform vec4 unkView;
      #include <unk_visibility>
#include <unk_fill>
      attribute float part;
      centroid varying mediump vec3 vLight;
      centroid varying mediump vec2 vPulse;
      ${GLSL_BLOW}
      ${keep}
      void main(){
        vec3 origin=instanceMatrix[3].xyz;
        float k=hostKeeps(origin);
        vec3 v=position; v.xz*=k;
        vec3 p=(instanceMatrix*vec4(v,1.)).xyz;
        float a=fract(origin.x*7.31+origin.z*3.17), b=fract(origin.x*3.77-origin.z*5.91), tall=length(instanceMatrix[1].xyz), up=max(0.,position.y);
        // ash gives a little to the wind, and shivers when the ground is struck
        vec4 g=gustAt(origin.xz); vec2 sway=vec2(.864,.503)*(mix(g.z,g.w,b)*.016*tall+sin(unkTime*(9.+4.*b)+a*40.)*.004*g.r*tall);
        if(uBlows>0) sway+=blowAt(origin.xz,11.+5.*b,b)*.085*tall;
        p.xz+=sway*up*up;
        if(part==2.){ float f=max(0.,.94-position.y)*tall; p.xz+=(vec2(.864,.503)*(.25+.5*g.r)+vec2(-.503,.864)*sin(unkTime*5.+f*7.+a*30.)*.16*(.3+g.r))*f; p.y+=f*.30*g.r; }
        vec3 n=normalize(mat3(instanceMatrix)*vec3(normal.x,0.,normal.z)+1.e-5);
        // A triangular shaft projects to 1.5–1.73 radii. Keep at least a
        // pixel of coverage on the phone path, attenuating
        // the extra area into the same haze as the horizon.
        float dist=distance(cameraPosition,p);
        float radius=max(.020,dist*.00040+.008);
        float pixel=2.*dist*unkView.y/projectionMatrix[1][1];
        float wide=max(radius,unkStaticNear*.69*pixel);
        if(part==0.) p+=normalize(mat3(instanceMatrix)*vec3(position.x,0.,position.z))*(wide-.020)*k; // away from the axis, not along the face: the faces must stay joined
        else if(part==1.) p+=normalize(mat3(instanceMatrix)*vec3(position.x+1e-5,0.,0.))*(wide-.016)*k*step(.004,abs(position.x));
        vec3 d=p-cameraPosition; float t=length(d); d/=t;
        float sun=max(0.,dot(unkLight,n)), head=step(.5,part)*step(part,1.5);
        vec3 wood=mix(vec3(.026,.021,.016),vec3(.115,.104,.088),a*a)*mix(1.,.72+.56*b,.8); // most are black with wet, a few have gone silver
        vec3 alb=part>1.5?mix(vec3(.028,.030,.034),vec3(.115,.026,.018),step(.45,b)):mix(wood,vec3(.050,.040,.034),head); float wl=p.y-.045; alb*=mix(.35,1.,smoothstep(.05,.75,wl));
        vec3 gold=unkSolar*unkVisibility(p);
        float glint=pow(max(0.,dot(n,normalize(unkLight-d))),32.)*head;
        vec3 lit=alb*(unkIrradiance(n)*(.45+.28*up)+gold*sun*.95)+gold*glint*sun*.26; lit*=mix(1.,.30,uHost.x);
        float fog=airOver(p,d,t);
        vLight=mix(unkFogColor(d),lit,(1.-fog)*radius/wide);
        vPulse=vec2(position.y*.16+fract(a*73.),(1.-fog)*step(.62,a)*smoothstep(46.,26.,length(origin.xz))*smoothstep(.1,1.2,p.y));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      centroid varying mediump vec3 vLight;
      centroid varying mediump vec2 vPulse;
      uniform float uGhost,unkTime;
      void main(){
        mediump float ph=fract(vPulse.x-unkTime*.22);
        mediump float glow=uGhost*vPulse.y*smoothstep(0.,.55,ph)*(1.-smoothstep(.86,1.,ph));
        gl_FragColor=vec4(vLight+vec3(.24,.125,.036)*glow,1.);
      }`,
  });
}

/** What the water shows of the field. A riffled pool never holds a shaft: it holds the dark of a company and the pale of a reed bed, frayed at
 *  the top. x, z, height, width; then how dense, warm (1 reed) or cold (0 iron and ash), seed */
export function sheen(list: Float32Array, host: { value: THREE.Vector4 }) {
  const g = new THREE.InstancedBufferGeometry(), b = new THREE.InstancedInterleavedBuffer(list, 8); const p: number[] = [], ix: number[] = []; for (let k = 0; k < 4; k++) for (const s of [-1, 0, 1]) p.push(s, k / 3, 0); for (let k = 0; k < 3; k++) for (let s = 0; s < 2; s++) { const a = k * 3 + s; ix.push(a, a + 1, a + 4, a, a + 4, a + 3); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); g.setAttribute('a', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('b', new THREE.InterleavedBufferAttribute(b, 4, 4)); g.instanceCount = list.length / 8;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uHost: host, ...airU }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `${GLSL_AIR}
      #include <unk_visibility>
#include <unk_fill>
      attribute vec4 a,b; uniform vec4 uHost; uniform vec3 unkLight; varying mediump vec4 vC; varying mediump vec2 vU;
      void main(){ vec3 c=vec3(a.x,0.,a.y); vec2 f=normalize(cameraPosition.xz-a.xy+1e-4); vec3 r=vec3(f.y,0.,-f.x); float y=position.y; vec3 p=c+r*position.x*a.w*(1.-.35*y)+vec3(b.w*y,a.z*y*(1.-.28*position.x*position.x*step(.9,y)),b.w*y*.6);
        vec3 d=p-cameraPosition; float t=length(d); d/=t; vec3 gold=unkSolar*unkVisibility(p); float front=.5+.5*dot(vec3(f.x,0.,f.y),unkLight);
        vec3 lit=mix(vec3(.050,.045,.038),vec3(.155,.118,.062),b.y)*(unkIrradiance(vec3(f.x,0.,f.y))*.54+gold*front*mix(.30,.42,b.y)*(.3+.7*y));
        float air=airOver(p,d,t); vC=vec4(mix(unkFogColor(d),lit,1.-air),b.x*(1.-b.y<.5?1.:1.-uHost.x)*smoothstep(3.,9.,t)); vU=vec2(position.x,y); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `varying mediump vec4 vC; varying mediump vec2 vU; void main(){ mediump float a=vC.a*(1.-vU.x*vU.x)*(1.-smoothstep(.45,1.,vU.y)); gl_FragColor=vec4(vC.rgb*a,a); }` }));
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.layers.enable(7); m.renderOrder = 5; m.name = 'sheen'; return m;
}
