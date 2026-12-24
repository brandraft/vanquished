// Where the standard stood. The floor already draws the pool at WATER_Y.
// A raised, broken lip hides the edge of the cavity. The last wave dies
// into the actual reflection underneath, leaving only a few ridges of peat.
import * as THREE from 'three';
import type { Stage } from '../core/types.ts';
import { groundU } from '../world/groundbake.ts';
import { vnoise } from '../world/kit.ts';
import { U, WATER_Y } from './shared.ts';

function tornRim() {
  const segments = 160;
  // Radius relative to the mouth, relief above the pool in millimetres.
  const rings = [
    [0, 0], [.47, 0], [.86, 0], [.96, 1], [1.035, 8], [1.10, 11], [1.18, 11],
    [1.28, 8], [1.43, 5], [1.59, 3], [1.83, 1], [2, 0], [2.65, 0], [4, 0],
  ];
  const positions: number[] = [], bank: number[] = [], indices: number[] = [];
  for (let j = 0; j < rings.length; j++) {
    const [r, h] = rings[j];
    for (let i = 0; i < segments; i++) {
      const a = i * Math.PI * 2 / segments, x = Math.cos(a), z = Math.sin(a);
      const lump = vnoise(3 * x + 14, 3 * z), chip = vnoise(9 * x, 9 * z + 18);
      // Two channels where the wall gave way under the sideways load.
      const breach = Math.max(Math.exp(29 * (x * .8 + z * .6 - 1)), .84 * Math.exp(55 * (-x * .96 + z * .28 - 1)));
      const width = .07 + .006 * x + .006 * Math.cos(2 * a - .52) + .008 * lump + .004 * chip;
      const radius = r * (width + .002 * vnoise(14 * x + r * 5, 14 * z));
      const relief = h * Math.max(.06, .84 + .58 * lump + .33 * chip + .15 * vnoise(16 * x + r * 7, 16 * z)) * (1 - breach);
      positions.push(x * radius, relief * .001, z * radius);
      bank.push(r, j ? breach : 0, j ? lump : 0);
      if (j) {
        const b = j * segments + i, c = j * segments + (i + 1) % segments;
        if (j > 1) indices.push(b - segments, c - segments, b);
        indices.push(b, c - segments, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('bank', new THREE.Float32BufferAttribute(bank, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const vertex = /* glsl */`
  attribute vec3 bank;
  uniform vec4 progress;
  varying vec3 vWorld, vBank, vNormal;
  varying vec2 vOffset;
  void main() {
    float openAmount=progress.x, settle=smoothstep(.26,1.,progress.y);
    vec3 p=position;
    float width=mix(.57,1.,openAmount), relief=openAmount*(1.-settle*(.73+.22*bank.y));
    p.xz*=width;
    p.y*=relief;
    vNormal=normal*vec3(relief,width,relief);
    vOffset=p.xz;
    vBank=bank;
    vWorld=(modelMatrix*vec4(p,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  }
`;

const fragment = /* glsl */`
  #include <unk_water>
  #include <unk_sky>
  uniform sampler2D uMud;
  uniform vec4 progress;
  varying vec3 vWorld, vBank, vNormal;
  varying vec2 vOffset;
  void main() {
    float f=progress.y, time=progress.z, age=progress.w;
    vec2 p=vWorld.xz;
    vec3 V=normalize(cameraPosition-vWorld);
    float d=length(vOffset);
    vec2 dir=vOffset/max(d,.0005);
    vec4 mud=texture2D(uMud,p*1.9);
    vec4 grit=texture2D(uMud,p*3.65+.14);
    float r=vBank.x+(mud.b-.34)*.19+(grit.b-.34)*.11;
    float aa=max(fwidth(r)*.65,.021);
    float bank=smoothstep(.94-aa,.97+aa,r)*(1.-smoothstep(1.26,1.83,r+.24*vBank.z));
    float inside=1.-smoothstep(.94-aa,.97+aa,r);
    // The near channel goes first. The last air pocket collapses off centre.
    float flow=smoothstep(.025,.765,f);
    float tongue=smoothstep(.015,.29,f)*(1.-smoothstep(.49,.72,f));
    float pocket=length(vOffset+vec2(.012,.009)*tongue);
    float surge=tongue*(.49*vBank.y+.22*vBank.z+.057*sin(65.*d+time*4.8));
    float front=r-1.04+1.16*flow+surge+(pocket-d)*14.;
    float wet=smoothstep(-aa,aa,front);
    float curl=exp(-abs(front)*9.)*smoothstep(.02,.15,f)*(1.-smoothstep(.66,.8,f));
    float edge=exp(-abs(r-.95)*11.);
    // A short inward train, then a single widening ring when the centre closes.
    float inward=cos(d*340.+time*13.)*curl;
    float outD=d-(f-.64)*.93;
    float wave=sin(outD*186.)*exp(-outD*outD*495.)*smoothstep(.6,.71,f)*(1.-smoothstep(.75,.995,f));
    float pluck=d-age*.39;
    float first=sin(pluck*160.)*exp(-pluck*pluck*440.-age*2.8);
    vec2 slope=unkRippleAt(p).xy+dir*(.10*inward+.094*wave+.063*first+.112*edge);
    slope+=(texture2D(unkTile,p*1.22+time*vec2(.05,-.025)).rg-.5)*(.019+.25*curl);
    vec3 n=normalize(vec3(slope.x,1.,slope.y));
    vec3 ray=reflect(-V,n); ray.y=abs(ray.y)+.002;
    vec3 sky=unkSkyR(ray);
    float sun=max(dot(ray,unkSun),0.);
    sky+=vec3(1.,.70,.38)*(2.6*pow(sun,260.)+9.*pow(sun,2600.));
    vec4 mirror=unkMirrorAt(vWorld,n);
    float fresnel=.038+1.09*pow(1.-clamp(dot(n,V),0.,1.),5.);
    vec3 pool=mix(vec3(.003,.0029,.0023),mix(sky,mirror.rgb,mirror.a),min(fresnel,1.));
    pool=unkPoolOver(pool,sky,sky,V);
    // A bright, broken meniscus follows the advancing water. The steep
    // inner face sees almost no sky until the pool has filled.
    float glint=exp(-abs(front)*24.)*curl*(.42-.28*dot(dir,V.xz));
    vec3 wall=vec3(.0025,.00165,.0012)*(.2+1.7*mud.a)*smoothstep(.25,.98,r);
    vec3 water=mix(wall,pool,wet)+sky*glint*(.25+.56*grit.a);
    vec2 rough=(mud.rg-.5)*.96+(grit.rg-.5)*.58;
    vec3 N=normalize(vNormal+vec3(rough.x,0.,rough.y));
    vec3 ref=reflect(-V,N);
    float glaze=pow(1.-clamp(dot(N,V),0.,1.),4.);
    vec3 earth=vec3(.030,.0225,.0155)*(.31+.8*mud.a)*(.36+.64*max(N.y,0.));
    earth+=unkSkyR(ref)*smoothstep(-.12,.19,ref.y)*(.014+.52*glaze)*(.32+grit.a);
    earth*=mix(.23,1.,smoothstep(.95,1.13,r));
    float over=smoothstep(.03,.35,f)*vBank.y;
    over+=smoothstep(.53,1.,f)*(.52+.36*grit.a);
    bank*=1.-clamp(over,0.,.95);
    float ring=(1.-smoothstep(.18,.285,d))*min(1.,abs(wave)*1.4+abs(first));
    float coverage=max(inside*(1.-smoothstep(.77,1.,f)),ring);
    float alpha=bank+(1.-bank)*coverage;
    gl_FragColor=vec4(mix(water,earth,bank/max(alpha,.001)),alpha*smoothstep(0.,.35,progress.x));
  }
`;

export function createHole(stage: Stage) {
  // Opening, fill, time, age of the pull. One draw, no private render target.
  const progress = new THREE.Vector4(0, 0, 0, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...U, uMud: groundU.uMud, progress: { value: progress } },
    vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(tornRim(), material);
  mesh.name = 'standard-hole';
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  stage.scene.add(mesh);
  return {
    place(x: number, z: number) {
      mesh.position.set(x, WATER_Y + .0007, z);
      mesh.updateMatrix();
    },
    open(k: number) {
      progress.x = THREE.MathUtils.clamp(k, 0, 1);
      mesh.visible = progress.x > 0;
      if (!mesh.visible) progress.w = 0;
    },
    fill(k: number) { progress.y = THREE.MathUtils.clamp(k, 0, 1); },
    update(dt: number, time: number) {
      if (!mesh.visible) return;
      progress.z = time;
      progress.w = Math.min(2, progress.w + dt);
    },
  };
}
