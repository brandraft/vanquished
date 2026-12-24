// What floats: broken reed, bark, a leaf or two. It lies where the wind left it until the pool moves; then it rides the waves, is thrown out by
// a blow, dragged along by a leg, and runs aground. Places are kept here, the rocking is read from the wave map by the vertex shader.
import * as THREE from 'three';
import { U } from './shared.ts';

const REACH = 12.5;
export class Drift {
  readonly mesh: THREE.InstancedMesh; private n: number; private p: Float32Array; private v: Float32Array; private at: THREE.InstancedBufferAttribute; private turn = 0; private awake = 0; private placed = false;
  private wet: (x: number, z: number) => number; private rnd: () => number;
  constructor(low: boolean, wet: (x: number, z: number) => number, rnd: () => number) {
    const n = this.n = low ? 96 : 360; this.wet = wet; this.rnd = rnd; this.p = new Float32Array(n * 4); this.v = new Float32Array(n * 3);
    // one stalk: a flat, slightly bowed blade that is split at one end; bark is the same thing, short and wide
    const g = new THREE.BufferGeometry(), S = 5, p: number[] = [], q: number[] = [], ix: number[] = []; for (let i = 0; i <= S; i++) for (const e of [-1, 0, 1]) { const u = i / S - 0.5; p.push(u, e ? 0 : 0.42, e * (0.5 - 0.30 * Math.pow(Math.abs(u) * 2, 3)) + 0.55 * u * u); q.push(e * 0.35, 1, 0); } for (let i = 0; i < S; i++) for (let e = 0; e < 2; e++) { const a = i * 3 + e, b = a + 3; ix.push(a, a + 1, b, b, a + 1, b + 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q, 3)); g.setIndex(ix);
    const how = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const r = rnd(), bark = rnd() < 0.15, chaff = i % 6 > 1; how.set([bark ? 0.03 + 0.07 * r : chaff ? 0.025 + 0.07 * r : 0.10 + 0.30 * r * r, bark ? 0.016 + 0.030 * rnd() : chaff ? 0.006 + 0.008 * rnd() : 0.007 + 0.007 * rnd(), rnd(), bark ? 1 : 0], i * 4); }
    this.at = new THREE.InstancedBufferAttribute(this.p, 4); this.at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAt', this.at); g.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4));
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aAt,aHow; uniform sampler2D unkRipple; uniform vec4 unkRippleBox; varying vec3 vTone; float hAt(vec2 w){ vec2 u=(w-unkRippleBox.xy)/unkRippleBox.z+.5; return any(greaterThan(abs(u-.5),vec2(.48)))?0.:textureLod(unkRipple,u,0.).r; }`)
        .replace('#include <beginnormal_vertex>', `float cy=cos(aAt.z), sy=sin(aAt.z); mat2 tu=mat2(cy,sy,-sy,cy); vec2 wh=aAt.xy; float h0=hAt(wh); vec2 sl=vec2(hAt(wh+vec2(.12,0.))-hAt(wh-vec2(.12,0.)),hAt(wh+vec2(0.,.12))-hAt(wh-vec2(0.,.12))); sl/=1.+length(sl)*3.; vec3 objectNormal=normalize(vec3(normal.x*.3-sl.x*.6,1.,normal.z*.3-sl.y*.6));`)
        .replace('#include <begin_vertex>', `vec2 bl=tu*vec2(position.x*aHow.x,position.z*aHow.y+position.x*position.x*aHow.x*(aHow.z-.5)*.5*(1.-aHow.w)); vec3 transformed=vec3(wh.x+bl.x,aAt.w+position.y*aHow.y+clamp(h0,-.5,.5)*.030+dot(sl,bl)*.35,wh.y+bl.y); vTone=mix(mix(vec3(.070,.052,.030),vec3(.150,.118,.076),aHow.z*aHow.z),vec3(.030,.022,.016),aHow.w);`)
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal=(viewMatrix*vec4(objectNormal,0.)).xyz;').replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*vec4(transformed,1.); gl_Position=projectionMatrix*mvPosition;')
        .replace('#include <worldpos_vertex>', '#if defined(USE_ENVMAP)||defined(USE_SHADOWMAP)||NUM_SPOT_LIGHT_COORDS>0\n vec4 worldPosition=vec4(transformed,1.);\n#endif');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTone;').replace('#include <color_fragment>', 'diffuseColor.rgb=vTone;');
    };
    m.customProgramCacheKey = () => 'drift3'; this.mesh = new THREE.InstancedMesh(g, m, n); const I = new THREE.Matrix4(); for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, I);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.mesh.name = 'drift'; void U;
  }
  /** something pushes the water at (x, z): outward at `out` and along (vx, vz), m/s, within r metres */
  push(x: number, z: number, r: number, vx: number, vz: number, out: number) {
    const p = this.p, v = this.v, R = r * 2.2, k2 = 1 / (r * r); for (let i = 0; i < this.n; i++) { const dx = p[i * 4] - x, dz = p[i * 4 + 1] - z, d = dx * dx + dz * dz; if (d > R * R) continue; const g = Math.exp(-d * k2 * 0.8), l = Math.sqrt(d) + 0.05; v[i * 3] += (vx + dx / l * out) * g; v[i * 3 + 1] += (vz + dz / l * out) * g; v[i * 3 + 2] += (dx * vz - dz * vx + ((i & 1) - 0.5) * out) * g * 1.6; } this.awake = 14;
  }
  update(dt: number, fx: number, fz: number, y: number) {
    const p = this.p, v = this.v, n = this.n; if (dt <= 0) return;
    if (!this.placed) { this.placed = true; for (let i = 0; i < n; i++) this.lay(i, fx, fz, y, true); this.at.needsUpdate = true; return; }
    // one in twelve is looked after each tick: is it still near, is it still afloat
    let moved = false; const s = this.turn = (this.turn + 1) % 12; for (let i = s; i < n; i += 12) { const dx = p[i * 4] - fx, dz = p[i * 4 + 1] - fz; if (dx * dx + dz * dz > REACH * REACH * 1.3) { this.lay(i, fx, fz, y, false); moved = true; } else if (v[i * 3] * v[i * 3] + v[i * 3 + 1] * v[i * 3 + 1] > 1e-4 && this.wet(p[i * 4] + v[i * 3] * 0.2, p[i * 4 + 1] + v[i * 3 + 1] * 0.2) < 0.7) { v[i * 3] *= -0.15; v[i * 3 + 1] *= -0.15; v[i * 3 + 2] *= 0.2; } }
    if (this.awake > 0) { this.awake -= dt; moved = true; const d = Math.exp(-dt * 0.9); for (let i = 0; i < n; i++) { p[i * 4] += v[i * 3] * dt; p[i * 4 + 1] += v[i * 3 + 1] * dt; p[i * 4 + 2] += v[i * 3 + 2] * dt; v[i * 3] *= d; v[i * 3 + 1] *= d; v[i * 3 + 2] *= d; } }
    if (moved) this.at.needsUpdate = true;
  }
  private lay(i: number, fx: number, fz: number, y: number, first: boolean) { const R = this.rnd; for (let k = 0; k < 12; k++) { const a = R() * 6.2832, j = i - i % 6, raft = first && i % 6 && k < 6 && this.p[j * 4 + 3] > 0, r = raft ? 0.08 + R() * 0.55 : first ? 1.2 + Math.sqrt(R()) * REACH : REACH * (0.92 + 0.12 * R()), x = (raft ? this.p[j * 4] : fx) + Math.cos(a) * r, z = (raft ? this.p[j * 4 + 1] : fz) + Math.sin(a) * r * (raft ? 0.6 : 1); if (this.wet(x, z) < 0.9) continue; this.p.set([x, z, raft ? this.p[j * 4 + 2] + (R() - 0.5) * 2.6 : R() * 6.2832, y + 0.0015], i * 4); this.v.fill(0, i * 3, i * 3 + 3); return; } this.p[i * 4 + 3] = -5; this.p[i * 4] = fx; this.p[i * 4 + 1] = fz; }
}
