import { finishPlayer } from '../rig/fleshPlayer.ts';
import { addFlesh, type FleshGroup } from '../rig/flesh.ts';
import { addHands } from '../rig/hands.ts';
import { wearSkin } from './skin.ts';
import { wearGlove } from './glove.ts';
import { readGeometry, hasAsset, readBitmap } from '../core/assets.ts';
// UMSH model loader.
import type { Quality } from '../core/types.ts';
import * as THREE from 'three';
import { BOSS_SKELETON, PLAYER_SKELETON } from '../rig/skeleton.ts';
import { createCharacterDepth, createCharacterMaterial, type CharacterMaterial } from './materials.ts';

export interface UmshHeader { vertexFinish?: boolean; flesh?: FleshGroup[]; /** arm and finger bones at the end of the palette, in this order */ hands?: Record<'L' | 'R', string[]>; name: string; kind: 'player' | 'boss' | 'prop'; skinned: boolean; verts: number; tris: number; min: number[]; max: number[]; parts: { name: string; start: number; count: number }[]; tex: { n?: string; m?: string }; buffers: Record<'pos' | 'nrm' | 'uv' | 'skinIndex' | 'skinWeight' | 'surf' | 'index', number> }
export interface Model { mesh: THREE.SkinnedMesh | THREE.Mesh; header: UmshHeader; material: CharacterMaterial;
  select?: (camera: THREE.PerspectiveCamera, tier: Quality) => void;
  /** show or hide a named part. Hidden parts are cut out of the index buffer, still one draw call */ setPart(name: string, on: boolean): void }
export interface LoadOpts { lo?: boolean; quality?: Quality; /** existing bones in skeleton order; default builds a rest-pose set */ bones?: THREE.Bone[]; silt?: number; wetLine?: number }

export const initialMaps = new Set<THREE.Texture>();
// Submit maps as they arrive. A separate browser task per upload lets
// input and compositor work through while the rest of the field streams.
let pump: (()=>void)|undefined;
export function uploadWhileLoading(renderer:THREE.WebGLRenderer) {
  let scheduled=false;
  pump=()=>{
    if(scheduled || !initialMaps.size)return;
    scheduled=true;
    setTimeout(()=>{
      scheduled=false;
      const texture=initialMaps.values().next().value;
      if(!texture || !pump)return;
      renderer.initTexture(texture);
      initialMaps.delete(texture);
      pump();
    },0);
  };
  pump();
}
export function finishUploads(){ pump=undefined; }
const texture = async (url: string, small: boolean) => { const bmp = await readBitmap(url); const t = new THREE.Texture(bmp); t.flipY = false; t.anisotropy = small ? 2 : 8; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; if (import.meta.env.PROD) { initialMaps.add(t); pump?.(); } return t; };

/** ankle bones of everyone who stands in the water. The stage turns them into dark contact on the ground */
export const FEET: { ankle: THREE.Bone; rest: number; r: number; mesh: THREE.Object3D }[] = [];
export function restBones(kind: 'player' | 'boss') {
  const def = kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON, at = new Map(def.bones.map(b => [b.name, b.rest])), out: THREE.Bone[] = [], by = new Map<string, THREE.Bone>();
  for (const b of def.bones) { const o = new THREE.Bone(); o.name = b.name; const p = b.parent ? at.get(b.parent)! : [0, 0, 0]; o.position.set(b.rest[0] - p[0], b.rest[1] - p[1], b.rest[2] - p[2]); if (b.parent) by.get(b.parent)!.add(o); by.set(b.name, o); out.push(o); } return out;
}
/** bind matrices straight from the rest table, independent of the bones' current pose */
export function restInverses(kind: 'player' | 'boss') { return (kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON).bones.map(b => new THREE.Matrix4().makeTranslation(-b.rest[0], -b.rest[1], -b.rest[2])); }

// Vite enumerates files, so unfinished character bakes do not produce 404s.
const available = import.meta.glob('/public/assets/models/*_lod*.umsh', { query: '?url' });
async function geometry(url: string) {
  const {buf,base,header,pos,index}=await readGeometry(url);
  const {verts:V,buffers:b,min}=header, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(buf, base + b.nrm, V * 4), 4), 3, 0, true));
  g.setAttribute('uv0', new THREE.BufferAttribute(new Uint16Array(buf, base + b.uv, V * 2), 2, true)); g.setAttribute('surf', new THREE.BufferAttribute(new Uint8Array(buf, base + b.surf, V * 4), 4, true));
  if (header.skinned) { g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(buf, base + b.skinIndex, V * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buf, base + b.skinWeight, V * 4), 4, true)); }
  const full = new Uint32Array(buf, base + b.index, header.tris * 3); g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(...min as [number, number, number]), new THREE.Vector3(...header.max as [number, number, number])); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  const off = new Set<string>();
  function setPart(name: string, on: boolean) {
    if (on ? !off.delete(name) : off.has(name)) return;
    if (!on) off.add(name);
    // The rope is the final range. Releasing it needs no index upload.
    const last = header.parts.at(-1);
    if (last?.name === name && off.size === +!on && last.start + last.count === full.length) {
      g.setDrawRange(0, on ? full.length : last.start); return;
    }
    const ix = g.index!, a = ix.array as Uint32Array; let k = 0;
    for (const p of header.parts) if (!off.has(p.name)) { a.set(full.subarray(p.start, p.start + p.count), k); k += p.count; }
    ix.needsUpdate = true; g.setDrawRange(0, k);
  }
  return { g, header, setPart, buf, base };
}
export async function loadModel(url: string, o: LoadOpts = {}): Promise<Model> {
  const levels: number[] = [];
  if (o.quality && o.bones) for (let i = 1; i <= 2; i++) {
    const file = url.slice(url.lastIndexOf('/') + 1).replace('.umsh', '_lod' + i + '.umsh');
    if (hasAsset('assets/models/' + file) || '/public/assets/models/' + file in available) levels.push(i);
  }
  // A phone loads one skin, the middle one: the lightest reads as folded card. Larger screens keep
  // alternate geometry, sharing the skeleton, material, maps and uniforms.
  const phone = o.quality === 'low' && levels.length > 0;
  if (phone) levels.splice(1);
  const [alt, base] = await Promise.all([
    Promise.all(levels.map(i => geometry(url.replace('.umsh', '_lod' + i + '.umsh')).catch(() => null))),
    phone ? null : geometry(url),
  ]);
  const light = phone && alt[0]?.header.skinned ? alt[0] : null;
  const main = light ?? base ?? await geometry(url);
  const { g, header } = main;
  const dir = url.slice(0, url.lastIndexOf('/') + 1), lo = (f: string) => o.lo ? f.replace(/(\.\w+)$/, '_lo$1') : f, tx = (f?: string) => f ? texture(dir + lo(f), !!o.lo).catch(() => o.lo ? texture(dir + f, true).catch(() => null) : null) : null;
  const [n, m] = await Promise.all([tx(header.tex?.n), tx(header.tex?.m)]); const tall = header.kind === 'boss' ? 3.35 : header.kind === 'player' ? 1.78 : Math.max(0.5, header.max[1]);
  const material = createCharacterMaterial({ mobile: o.quality === 'low', blade: /^(sword|greatsword|bossSword|bladeL|bladeR)$/.test(header.name), normal: n, mask: m, silt: o.silt ?? (header.kind === 'boss' ? 0.62 : header.kind === 'player' ? 0.4 : 0), wetLine: o.wetLine ?? (header.kind === 'boss' ? 0.22 : 0.14) }, tall);
  // Forged surfaces store accessibility and edge polish in the second
  // UV component and surf.y. Retained pieces still use the original atlas.
  if (header.name === 'standard') {
    const compile = material.onBeforeCompile;
    material.defines = {...material.defines, UNK_BINDING: ''};
    const finish: typeof compile = (shader, renderer) => {
      compile.call(material,shader,renderer);
      shader.fragmentShader=shader.fragmentShader
        .replace('float sl=max(uSilt',poleFinish+'float sl=max(uSilt');
    };
    Object.defineProperty(material,'onBeforeCompile',{value:finish,configurable:true});
  }
  if (header.vertexFinish) {
    const compile = material.onBeforeCompile;
    material.defines = { ...material.defines, UNK_FORGED: '', ...(header.kind === 'boss' ? { UNK_KING: '' } : {}) };
    const finish: typeof compile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      if (header.kind === 'player') { finishPlayer(shader); wearGlove(shader); return; }
      if (header.kind !== 'boss') {
        shader.fragmentShader = shader.fragmentShader.replace('if(!gl_FrontFacing) rn=-rn;', `
          if(vMapUv0.x == 0.) {
            rn=normalize(vRestN); mk=vec3(vMapUv0.y,restAo,0.); restAo=1.;
          }
          if(!gl_FrontFacing) rn=-rn;`);
        return;
      }
      // vSurf is flat to keep material ids constant. Finish must instead
      // interpolate across the face, especially where it meets a return.
      shader.vertexShader = 'varying float vFinish;\n' + shader.vertexShader.replace('vRest=position;', 'vFinish=surf.y; vRest=position;');
      shader.fragmentShader = 'varying float vFinish;\n' + shader.fragmentShader
        .replace('if(!gl_FrontFacing) rn=-rn;', `
          bool forged=vMapUv0.x==0.;
          if(forged) {
            rn=normalize(vRestN); mk=vec3(vMapUv0.y,vFinish,0.); restAo=1.;
            if(vSurf.x==8. || vSurf.x==4.) mk.g=.48;
          }
          if(!gl_FrontFacing) rn=-rn;`)
        .replace('float occ=mk.r', `
          edge*=.27; mk.b*=.32;
          #ifndef UNK_MOBILE
          if(forged && L==0) {
            float pitting=smoothstep(.23,.63,.55*big+.45*fine);
            d.albedo=mix(vec3(.104,.102,.098),d.albedo,.51+.39*pitting);
            d.dn*=.57+.52*pitting;
          }
          #endif
          float occ=mk.r`)
        .replace('float sl=max(uSilt', (o.quality === 'low' ? pocketWeather : weather) + 'float sl=max(uSilt')
        .replace('diffuseColor.rgb=alb;', filterHighlights + 'diffuseColor.rgb=alb;')
        .replace('if(uHeat>0.)', reflected + 'if(uHeat>0.)');
      wearSkin(shader); wearGlove(shader, .518, .6);
    };
    // shared.ts wraps prototype assignments. Keep the captured callback
    // there and shadow the accessor only on this material instance.
    Object.defineProperty(material, 'onBeforeCompile', { value: finish, configurable: true });
  }
  let mesh: THREE.SkinnedMesh | THREE.Mesh;
  if (header.skinned) { const kind = header.kind === 'boss' ? 'boss' : 'player', s = new THREE.SkinnedMesh(g, material); const bones = o.bones ?? restBones(kind); if (!o.bones) s.add(bones[0]);
    const palette = bones.slice(), inverses = restInverses(kind);
    if (header.flesh) addFlesh(header.flesh, main.buf, main.base, palette, inverses);
    if (header.hands) addHands(kind, header.hands, palette, inverses);
    s.bind(new THREE.Skeleton(palette, inverses), new THREE.Matrix4()); s.frustumCulled = false; mesh = s;
    const def = (kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON).bones; for (const n of ['footL', 'footR']) { const i = def.findIndex(b => b.name === n); if (i >= 0) FEET.push({ ankle: bones[i], rest: def[i].rest[1], r: kind === 'boss' ? 0.34 : 0.19, mesh: s }); } }
  else mesh = new THREE.Mesh(g, material);
  mesh.name = header.name; mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(1); mesh.customDepthMaterial = createCharacterDepth(material, tall);
  const variants = [main, main, main], standby: THREE.Mesh[] = [];
  if (!light) for (let i = 0; i < alt.length; i++) {
    const lod = alt[i];
    if (!lod || !lod.header.skinned || lod.header.kind !== header.kind) continue;
    variants[levels[i]] = lod;
    // The stage makes hidden objects visible only during warmup. Share
    // index and attribute buffers with the runtime mesh from that point.
    const warm = mesh.clone(false); warm.geometry = lod.g; warm.visible = false;
    warm.customDepthMaterial = mesh.customDepthMaterial; mesh.add(warm); standby.push(warm);
  }
  if (variants[2] === main) variants[2] = variants[1];
  let level = 0;
  function select(camera: THREE.PerspectiveCamera, tier: Quality) {
    const root = mesh.parent; if (!root) return;
    const d = camera.position.distanceTo(root.position) * Math.tan(camera.fov * Math.PI / 360);
    const unit = header.kind === 'boss' ? 3.35 : 1.78;
    const near = unit * (tier === 'ultra' ? 2.35 : .70);
    const far = unit * (tier === 'medium' ? 2.5 : 4.0);
    // High: the fight lives at 6 to 9 m from him. Coming back to the fine body
    // waits for 4.8 m, so the change does not happen while the two trade blows.
    const back = tier === 'ultra' ? .92 : .74;
    const next = tier === 'low' ? 2 : d < near * (level === 0 ? 1.08 : back) ? 0 : d < far * (level === 2 ? .92 : 1.08) ? 1 : 2;
    if (next !== level) {
      // The first title frame selects a camera LOD before stage.warmup().
      // Swap with its hidden holder so all levels, including the original
      // full skin, still participate in the loading draws exactly once.
      const target = variants[next].g;
      for (let i = 0; i < standby.length; i++) if (standby[i].geometry === target) {
        standby[i].geometry = mesh.geometry;
        break;
      }
      level = next; mesh.geometry = target;
    }
  }
  return { mesh, header, material, select: !light && alt.length ? select : undefined,
    setPart(name, on) { for (const variant of variants) variant.setPart(name, on); } };
}

// At phone size the finest cuts and strands span fractions of a pixel.
// Use the existing detail and broad stain samples, plus baked pigment.
const pocketWeather = /* glsl */`
  vec3 p=vRest;
  bool fibres=L==4 && forged;
  float farFade=1.;
  float visor=smoothstep(.19,.27,p.z)*smoothstep(2.922,2.997,p.y)*
    (1.-smoothstep(.143,.19,abs(p.x)))*(1.-smoothstep(3.205,3.29,p.y));
  // The welded uprights and the brow band carry the same dark iron as the bowl.
  if(forged && p.y>3.15) visor=0.;
  bool face=L==0 && visor>0.;
  float lid=1.-smoothstep(.004,.018,abs(p.y-3.10));
  float slot=step(.012,abs(p.x))*step(abs(p.x),.112);
  float eyes=slot*(1.-smoothstep(.006,.017,abs(p.y-3.114)));
  float cheek=1.-smoothstep(.007,.044,abs(p.y-3.108+.52*abs(p.x)));
  float mouth=1.-smoothstep(.005,.023,abs(p.y-3.01));
  if(metal) {
    float run=smoothstep(.37,.86,.83*big+.17*fine+.17*p.x);
    if(L==12 || L==5) alb=vec3(.059,.038,.018);
    alb=mix(alb*vec3(.80,.87,.94),vec3(.057,.021,.009),run*.61);
    me=mix(me,.36,run*.64);
    ro=.33+.22*run+.09*edge;
    d.dn*=.52;
    if(face) {
      alb=mix(alb,vec3(.089,.084,.072),.48*visor)*(1.-.87*eyes*visor);
      occ=max(occ,.71*visor);
    }
  } else if(L==8 && forged) {
    alb=mix(vec3(.029,.026,.021),vec3(.091,.088,.073),saturate(big*.48+occ-.42));
    alb=mix(alb,vec3(.016,.021,.018),vFinish*.71);
    alb*=max(.34,1.+(vBlack-.5)*1.68);
    occ=saturate(occ+.93*(vBlack-.5));
    ro=.72;
  } else if(fibres) {
    alb=mix(vec3(.008,.006,.005),vec3(.056,.047,.036),vBleach)*(1.-.53*vBlack*vBlack);
    d.dn=vec3(0.); d.h=.58;
    ro=.78-.18*vBlack;
    unkCloth=1.52;
  } else if(L==1) {
    alb*=vec3(.61,.48,.37)*(1.-.51*big);
    ro=.68;
  }
  float dirt=1.-smoothstep(.64,.97,p.y-.16*big-.096*p.x);
  alb=mix(alb,vec3(.038,.03,.018),dirt*.89);
  me*=1.-dirt*.8;
  ro=mix(ro,.84,dirt);
`;
// Runoff is in bind space, elongated with gravity. Concentrate it below
// fasteners and lips. The raised, exposed side has taken the weather.
const weather = /* glsl */`
  vec3 p=vRest;
  float pixel=max(length(fwidth(p)),.0002);
  float farFade=smoothstep(.002,.011,pixel);
  float rain=unkN3(p*vec3(51.,4.3,50.)+.56*(fine-.5));
  float down=smoothstep(.60,.83,rain*.76+fine*.24);
  float skySide=smoothstep(-.52,.51,p.x+.34*(big-.5));
  float boots=1.-smoothstep(.04,.85,p.y);
  float tidemark=.79+.17*skySide+.27*(big-.5)+.12*(fine-.5)+.108*down;
  float clay=1.-smoothstep(tidemark-.10,tidemark+.04,p.y);
  float waterStain=1.-smoothstep(.008,.047,abs(p.y-tidemark)+.014*(d.h-.45));
  bool fibres=L==4 && forged;
  float visor=smoothstep(.19,.27,p.z)*smoothstep(2.922,2.997,p.y)*
    (1.-smoothstep(.143,.19,abs(p.x)))*(1.-smoothstep(3.205,3.29,p.y));
  // The welded uprights and the brow band carry the same dark iron as the bowl.
  if(forged && p.y>3.15) visor=0.;
  bool face=L==0 && visor>0.;
  float ax=abs(p.x);
  float shelf=3.115-.021*ax;
  float lid=1.-smoothstep(.004,.012+pixel*.31,abs(p.y-shelf+.014));
  float slot=smoothstep(.006,.023,ax)*(1.-smoothstep(.084,.115,ax));
  float eyes=slot*(1.-smoothstep(.006,.014+pixel*.33,abs(p.y-shelf)));
  float cheek=1.-smoothstep(.007,.042,abs(p.y-3.108+.52*ax));
  float mouth=1.-smoothstep(.005,.022,abs(p.y-3.01+.077*ax));
  if (metal) {
    float drain=smoothstep(.24,.76,.52*skySide+.39*fine+.43*cav);
    float run=smoothstep(.37,.83,skySide*.29+(1.-big)*.46+down*.47*drain+.38*cav);
    float scrub=smoothstep(.42,.7,fine*.56+big*.44);
    float rub=edge*(1.-.68*farFade)*(.12+.71*scrub);
    float hide=1.-smoothstep(.018,.066,abs(p.y-2.14-.119*sin(p.x*5.-.42)));
    // Long old oblique cuts traverse neighbouring plates. The lower lip
    // catches a broken line of light. The cut itself holds brown oxide.
    float mark=dot(p,vec3(-.47,.85,.27))+.004*(fine-.5);
    float cuts=min(abs(mark-2.186),abs(mark-2.165)+.0012);
    float torn=smoothstep(.16,.36,p.x)*(1.-smoothstep(.64,.84,p.x));
    cuts=min(cuts+.05*(1.-torn),abs(mark-1.317)+.06*(1.-smoothstep(.03,.26,-p.x)));
    float nick=(1.-smoothstep(.001,.005+pixel*.31,cuts))*(1.-farFade*.8);
    float damage=saturate(.66*run+(.12+.46*drain)*down+.72*nick+.32*hide);
    if(L!=2) {
      vec3 oxide=mix(vec3(.016,.010,.006),vec3(.079,.027,.010),fine*.74+d.h*.26);
      vec3 iron=mix(alb,vec3(.020,.023,.028),.23)*vec3(.74,.82,.89)*(.79+.21*big);
      if(L==12 || L==5) {
        float remnant=smoothstep(.54,.76,.5*big+.37*fine+.13*rain);
        iron=mix(vec3(.029,.021,.014),vec3(.148,.089,.035),.23+.69*remnant);
        rub*=.15;
      }
      alb=mix(iron,oxide,damage*.82);
      alb=mix(alb,vec3(.105,.104,.091),rub*.47);
      alb*=1.-.61*nick;
      if(forged && L==0 && p.y>3.15){
        alb=mix(alb,vec3(.019,.021,.027)*(.71+.62*fine),.58);
      }
      ro=.30+.26*damage+.04*farFade-.036*rub;
      me=mix(.91,.28,damage);
      d.dn*=.39+.28*damage;
      if(face){
        float brow=1.-smoothstep(.012,.047,abs(p.y-3.163-.08*ax));
        float bridge=1.-smoothstep(.006,.027,ax);
        float bevel=max(max(lid*slot,.62*cheek),max(.69*brow,.78*bridge));
        alb=mix(alb,mix(vec3(.048,.045,.041),vec3(.142,.130,.112),bevel),.61*visor);
        alb*=1.-.88*eyes*visor;
        me=mix(me,.51,visor);
        ro=mix(ro,.58+.14*damage,visor);
        occ=max(occ,(.57+.29*bevel)*visor);
      }
    }
  } else if(L==8 && forged) {
    // A cool vein path runs along the same tracts as the raised skin.
    float mottled=smoothstep(.18,.81,.45*fine+.33*big+.22*d.h);
    float bruise=smoothstep(.4,.8,.49*rain+.51*big);
    float stain=saturate((.91-occ)*1.76+.20*bruise+.19*down);
    float spot=smoothstep(.45,.72,.26*fine+.22*rain+.52*(1.-d.h));
    alb=mix(vec3(.041,.036,.031),vec3(.087,.086,.070),mottled);
    alb=mix(alb,vec3(.024,.018,.014),stain*.9);
    alb=mix(alb,vec3(.011,.021,.019),vFinish*.69);
    alb=mix(alb,vec3(.137,.081,.048),vBleach*.88);
    alb*=1.-.39*spot+.98*(d.h-.49);
    float ridge=vBlack-.5;
    alb*=max(.34,1.+ridge*1.68);
    occ=saturate(occ+.93*ridge);
    occ*=1.-.11*spot-.10*stain;
    ro=.67+.17*stain;
    d.dn*=.46;
  } else if (fibres) {
    // Follow each ribbon across its fold instead of projecting a weave.
    float tuft=vFinish*7.+vBleach*7.+.36*fine;
    float resolving=1.-smoothstep(.11,.66,fwidth(tuft));
    float wet=smoothstep(.50,.94,vBlack+.25*(big-.5));
    float thread=.84+.16*cos(tuft*6.283185)*resolving;
    alb=mix(vec3(.008,.006,.005),vec3(.069,.057,.043),vBleach);
    alb*=thread*mix(.59,1.1,fine)*(1.-wet*.60);
    d.dn=vec3(0.); d.h=.58;
    ro=.81-.27*wet;
    unkCloth=1.7;
  } else if(L==1) {
    float soaked=saturate(.10+.66*big+.46*down+.59*boots);
    alb=mix(alb*.71,vec3(.008,.005,.004),soaked*.78);
    if(p.y>1.9 && p.y<2.43 && forged) {
      alb*=vec3(1.14,.71,.52);
      occ*=.84;
    }
    d.dn*=.63;
    ro=.78-.27*soaked;
  }
  if(p.y<1.35){
    float dirt=saturate(.84*clay+.38*boots+.16*down);
    vec3 peat=mix(vec3(.011,.008,.005),vec3(.058,.042,.022),fine*.60+rain*.4);
    alb=mix(alb,peat,dirt*.90);
    alb+=vec3(.030,.020,.012)*waterStain*(.29+.7*fine);
    me*=1.-dirt*.89;
    ro=mix(ro,.85,dirt);
  }
`;
const filterHighlights = /* glsl */`
  // Nearly black oxides hold a film of water. Preserve the angular
  // reflection in direct light and absorb most of the broad sky fill.
  float faceLight=face?visor:0.;
  if(metal){
    // Polished margins expose the metal beneath the oxide.
    alb*=mix(mix(L==2?.45:.53,.95,edge),1.,faceLight);
    if(L==5 || L==12) ro=max(.58,ro);
  } else if(L==1){
    alb=min(alb*.29,vec3(.014,.008,.005));
  } else if(L==8 && forged){
    alb*=vec3(.78,.74,.72);
    if(vFinish>.89){
      // Dirt sits under the broken nail. Its free edge catches the sun.
      float lip=smoothstep(.44,.71,vBlack);
      alb=mix(vec3(.007,.005,.003),vec3(.09,.071,.047),lip)*(.54+.69*fine);
      ro=.56+.14*(1.-lip);
      occ*=.54+.46*lip;
    } else if(p.x < -1.12){
      float blot=unkN3(p*vec3(76.,42.,91.));
      float mottling=unkN3(p*205.);
      alb=mix(alb*vec3(.85,.89,.95),vec3(.019,.011,.009),
        .51*smoothstep(.48,.76,.24*fine+.52*blot+.24*mottling));
      alb*=.58+.74*mottling;
      ro=.52+.28*blot;
    }
  }
  // Broaden the specular lobe by the variance of the pixel's normal.
  vec3 dx=dFdx(unkN),dy=dFdy(unkN);
  float variance=min(.21,.46*(dot(dx,dx)+dot(dy,dy)));
  ro=sqrt(sqrt(min(1.,ro*ro*ro*ro+variance)));
  unkGlint*=metal?.47:.67;
`;
const reflected = /* glsl */`
  if(metal){
    float body=L==2?.82:1.;
    vec3 ironLight=outgoingLight*body+reflectedLight.directSpecular*(.89-body);
    outgoingLight=mix(ironLight,outgoingLight,faceLight);
  } else if(L==1) {
    outgoingLight*=.16;
  } else if(fibres) {
    outgoingLight*=.82;
  }
  if(face){
    // Reflected sky along the lower eye rim and folded cheek.
    float ridge=.72*lid*slot+.39*cheek+.33*mouth;
    outgoingLight+=unkIrradiance(unkN*mat3(viewMatrix))*(.04+.52*ridge)*(.72+.53*fine)*visor*unkAo;
    outgoingLight*=1.-eyes*.58*visor;
  }
  if(fibres) {
    float halo=1.-saturate(abs(dot(unkN,normalize(vViewPosition))));
    outgoingLight*=1.-.82*halo*halo;
    outgoingLight*=1.-.08*farFade;
  }
  float peak=max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b);
  float excess=max(peak-.27,0.);
  outgoingLight*=(peak-excess+excess/(1.+excess*3.1))/max(peak,.0001);
`;

// Rain stains the ash pole. The binding goes almost black where his
// thumb rubs through the outer hide. Leave the spear finish alone.
const poleFinish = /* glsl */`
  if(L==6) {
    alb*=vec3(.32,.34,.39)*(.72+.53*fine);
    ro=max(.65,ro);
    d.dn*=.53;
  } else if(L==1) {
    float y=vRest.y;
    float worn=(1.-smoothstep(.065,.215,abs(y)))*(.37+.78*fine);
    float dark=smoothstep(.38,.73,.53*big+.47*fine);
    alb=mix(alb*vec3(.39,.275,.19),vec3(.026,.013,.007),.64*dark);
    alb*=1.-.63*worn;
    d.dn*=.65-.34*worn;
    ro=.73-.23*worn;
  } else if(L==7) {
    alb*=vec3(.48,.41,.34)*(.75+.43*big);
    ro=.79;
  }
`;
