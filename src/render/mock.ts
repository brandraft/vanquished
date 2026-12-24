// Stand-in content for tests and benchmarks. Not used by the game.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from './shared.ts';
import { createCharacterMaterial, createSurfaceMaterial } from './materials.ts';
let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export function mockGround() {
  const g = new THREE.PlaneGeometry(400, 400, 200, 200).rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ color: 0x14110d, roughness: 0.92, metalness: 0 });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\n#include <unk_noise>\n#include <unk_sky>\n#include <unk_water>')
      .replace('#include <opaque_fragment>', `float wet=smoothstep(.46,.52,unkFbm2(vW.xz*.16+3.)); vec3 V=normalize(cameraPosition-vW); vec3 rp=unkRippleAt(vW.xz);
        vec2 w=vec2(unkN2(vW.xz*5.+unkTime*.6),unkN2(vW.xz*5.+9.-unkTime*.5))-.5; vec3 n=normalize(vec3(w.x*.02+rp.x*1.2,1.,w.y*.02+rp.y*1.2));
        vec3 rd=reflect(-V,n); rd.y=abs(rd.y); vec3 refl=unkSkyR(rd); vec4 mr=unkMirrorAt(vW,n); refl=mix(refl,mr.rgb,mr.a);
        float fr=.03+.97*pow(1.-max(dot(n,V),0.),5.); outgoingLight=mix(outgoingLight*(.5+unkFbm2(vW.xz*3.)),mix(vec3(.006,.006,.006),refl,fr),wet);\n#include <opaque_fragment>`)
      .replace('#include <common>', 'uniform float unkTime;\n#include <common>');
  };
  const o = new THREE.Mesh(g, m); o.receiveShadow = true; return o;
}
export function mockSpears(n: number) {
  const hi = mergeGeometries([new THREE.CylinderGeometry(0.018, 0.024, 4, 7, 4).translate(0, 2, 0), new THREE.ConeGeometry(0.05, 0.4, 6, 3).scale(1, 1, 0.35).translate(0, 4.2, 0), new THREE.CylinderGeometry(0.03, 0.025, 0.2, 7).translate(0, 3.9, 0)])!;
  const m = new THREE.InstancedMesh(hi, createSurfaceMaterial('wood'), n), d = new THREE.Object3D();
  for (let i = 0; i < n; i++) { const inside = i < 34, a = R() * 6.283, r = inside ? 6 + R() * 17 : 24.5 + Math.pow(R(), 1.6) * 75; d.position.set(Math.sin(a) * r, -0.2, Math.cos(a) * r); if (d.position.z > 14 && Math.abs(d.position.x) < 6) d.position.x += 9; d.rotation.set((R() - .5) * .45, R() * 6, (R() - .5) * .45); d.scale.setScalar(0.7 + R() * 0.7); d.updateMatrix(); m.setMatrixAt(i, d.matrix); }
  m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); return m;
}
export function mockKnight(h: number, pole: boolean, det: number) {
  const g: THREE.BufferGeometry[] = [], s = h / 1.8, cap = (r: number, l: number, x: number, y: number, z: number, rz = 0, rx = 0, sx = 1, sz = 1) => g.push(new THREE.CapsuleGeometry(r, l, 8 * det, 16 * det, 6 * det).scale(sx, 1, sz).rotateX(rx).rotateZ(rz).translate(x, y, z));
  cap(.15, .28, 0, 1.22, 0, 0, 0, 1.15, .8); cap(.13, .1, 0, .95, 0); cap(.105, .13, 0, 1.64, 0); cap(.12, .06, .22, 1.44, 0, .5, 0, 1.2); cap(.12, .06, -.22, 1.44, 0, -.5, 0, 1.2);
  cap(.05, .5, .3, 1.15, 0, .15); cap(.05, .5, -.32, 1.2, .1, -.25, -.4); cap(.075, .38, .11, .7, 0, .04); cap(.075, .38, -.11, .7, 0, -.04); cap(.058, .38, .13, .27, 0); cap(.058, .38, -.13, .27, 0); cap(.05, .16, .13, .05, .06, 0, 1.57); cap(.05, .16, -.13, .05, .06, 0, 1.57);
  const c = new THREE.PlaneGeometry(.42, .7, 20 * det, 20 * det), p = c.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 22) * .03 + Math.sin(p.getY(i) * 7) * .02); c.computeVertexNormals(); g.push(c.translate(0, .72, -.14));
  const o = new THREE.Group(), geo = mergeGeometries(g.map(x => x.index ? x : x))!.scale(s, s, s);
  const n = geo.attributes.position.count, sf = new Uint8Array(n * 4), cs = c.attributes.position.count; for (let i = 0; i < n; i++) { sf[i * 4] = i >= n - cs ? 3 : 0; sf[i * 4 + 1] = 255; } geo.setAttribute('surf', new THREE.BufferAttribute(sf, 4, true)); geo.setAttribute('uv0', geo.attributes.uv);
  const b = new THREE.Mesh(geo, createCharacterMaterial({ silt: h * .16 }, h)); o.add(b);
  if (pole) { o.add(new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 4.6, 10).translate(-.75, 2.3, .3), createSurfaceMaterial('wood')), new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2, 10, 20).translate(-.1, 3, .3), createSurfaceMaterial('clothRed'))); }
  o.traverse(m => { m.castShadow = m.receiveShadow = true; }); return o;
}
void U;
