import { environment } from './envCache.ts';
import { field } from '../core/screen.ts';
import * as THREE from 'three';
import type { Quality, Stage } from '../core/types.ts';
import { SUN_DIR, U, bindSight, smallPool } from './shared.ts';
import { Sky } from './sky.ts';
import { buildDetail } from './detail.ts';
import * as FX from './post.ts';
import { Mirror, Ripples } from './water.ts';
import { GpuTimer } from './timer.ts';
import { Pacing } from './pacing.ts';
import { FEET, initialMaps, uploadWhileLoading, finishUploads } from './model.ts';

export interface StageOpts { quality?: Quality; /** fixed internal scale: disables the dynamic resolution controller */ scale?: number; pixelRatio?: number }
/** What createStage really returns: the contract plus the parts the world and VFX build on. */
export interface StageX extends Stage {
  /** objects here draw after fog with depth available: soft particles, mist cards. Use `#include <unk_depth>` */
  readonly fx: THREE.Scene;
  readonly key: THREE.DirectionalLight;
  readonly mirror: Mirror; readonly ripples: Ripples; readonly sky: Sky;
  /** fine tuning of the volumetric light: density, sun gain, ambient gain, noise */
  readonly vol: { density: number; sun: number; ambient: number; noise: number; height: number };
  /** 0 = the long dusk, 1 = burnt gold, torn cloud. Takes about four seconds, or none after a cut */
  setMood(m: 0 | 1): void;
  /** the sun goes down: 0 = where it has always hung, 1 = half under the horizon, 1.6 = gone and its light with it. The first call, even with 0, starts painting the last sky (about 13 s); null = back to the long dusk, at once */
  setDusk(d: number | null): void;
  setScale(s: number | null): void;
  readonly renderId: number; onGpuTime?: (frame: number, ms: number) => void;
  passMs: Record<string, number>; pacing: Pacing;
  /** the window is changing size: cheap at once, right a moment later */ reshape(): void;
  dispose(): void;
}
interface Tier { samples: number; shadow: number; ao: number; vol: number; mirror: number; bloom: number; cap: number; far: number }
const TIERS: Record<Quality, Tier> = {
  low: { samples: 0, shadow: 1024, ao: 0, vol: 6, mirror: .31, bloom: 5, cap: 660, far: 1536 },
  medium: { samples: 4, shadow: 1536, ao: 1, vol: 8, mirror: 0.4, bloom: 6, cap: 1080, far: 1536 },
  high: { samples: 4, shadow: 2048, ao: 2, vol: 10, mirror: 0.5, bloom: 6, cap: 1200, far: 2048 },
  ultra: { samples: 4, shadow: 3072, ao: 3, vol: 16, mirror: 0.75, bloom: 6, cap: 1600, far: 2048 },
};
const STEPS = [1, .9, .81, .69];
const MOBILE = [1, .91, .82];
// In light space a 22 m shadow only spans 3.4 m vertically. Concentrate
// texels there and reserve depth for upstream silhouettes along the ray.
const NEAR_R = 14, NEAR_H = 9, FAR_R = 46, FAR_H = 28, DEPTH = 220;
export class Targets {
  main: THREE.WebGLRenderTarget; hz: THREE.WebGLRenderTarget; comp: THREE.WebGLRenderTarget; ldr: THREE.WebGLRenderTarget; ao: THREE.WebGLRenderTarget[] = []; vol: THREE.WebGLRenderTarget[] = [];
  bloom: THREE.WebGLRenderTarget[] = []; up: THREE.WebGLRenderTarget[] = []; dof: THREE.WebGLRenderTarget[] = [];
  used = 0;
  w: number; h: number;
  constructor(w: number, h: number, t: Tier) {
    this.w = w; this.h = h;
    const H = THREE.HalfFloatType, o = { type: H, depthBuffer: false } as const;
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    // Packed HDR preserves the sun with half the colour bandwidth of RGBA16F.
    const colour = t.ao ? { type: H } as const : { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const;
    this.main = new THREE.WebGLRenderTarget(w, h, { ...colour, samples: t.samples, depthTexture: depth, depthBuffer: true, stencilBuffer: false });
    this.comp = new THREE.WebGLRenderTarget(w, h, o);
    this.ldr = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const div = t.ao ? 2 : 4, hw = Math.ceil(w / div), hh = Math.ceil(h / div);
    this.hz = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    if (t.ao) for (let i = 0; i < 2; i++) this.ao.push(new THREE.WebGLRenderTarget(hw, hh, { depthBuffer: false, format: THREE.RGFormat, type: H }));
    if (t.vol) for (let i = 0; i < 3; i++) this.vol.push(new THREE.WebGLRenderTarget(hw, hh, o));
    const b = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false } as const;
    let bw = Math.ceil(w / 2), bh = Math.ceil(h / 2); for (let i = 0; i < t.bloom && bh > 4; i++) { this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, b)); this.up.push(new THREE.WebGLRenderTarget(bw, bh, b)); bw = Math.ceil(bw / 2); bh = Math.ceil(bh / 2); }
  }
  dofTargets() { if (!this.dof.length) for (let i = 0; i < 2; i++) this.dof.push(new THREE.WebGLRenderTarget(Math.ceil(this.w / 2), Math.ceil(this.h / 2), { type: THREE.HalfFloatType, depthBuffer: false })); return this.dof; }
  all() { return [this.main, this.hz, this.comp, this.ldr, ...this.ao, ...this.vol, ...this.bloom, ...this.up, ...this.dof]; }
  dispose() { this.main.depthTexture?.dispose(); for (const t of this.all()) t.dispose(); }
}

export function createStage(canvas: HTMLCanvasElement, opts: StageOpts = {}): StageX {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if(import.meta.env.PROD)uploadWhileLoading(renderer);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  renderer.autoClear = false; renderer.info.autoReset = false; renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 0);
  const packedSamples: Int32Array | null = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES);
  const phone = { ...TIERS.low, samples: packedSamples?.includes(2) ? 2 : packedSamples?.includes(4) ? 4 : 0 };
  const scene = new THREE.Scene(), fx = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x596068, 0.001); // switches the fog path on; the real fog lives in shared.ts
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 900); camera.position.set(0, 1.7, 12); camera.lookAt(0, 1.5, 0);
  U.unkView.value.z = camera.near; U.unkView.value.w = camera.far;
  const focus = new THREE.Vector3(0, 0, 0);

  buildDetail(renderer);
  let quality: Quality = opts.quality ?? 'high', tier = TIERS[quality];
  const sky = quality === 'low' ? new Sky(renderer, 1792, 544) : new Sky(renderer); sky.init(); scene.add(sky.mesh);

  // ── key light and its two shadow maps
  const key = new THREE.DirectionalLight(new THREE.Color(1, 0.735, 0.43), 6.4); key.castShadow = true; key.layers.enableAll();
  key.shadow.normalBias = .011; key.shadow.bias = -.00011; key.shadow.radius = 1.7; key.shadow.camera.layers.mask = 1;
  const farKey = new THREE.DirectionalLight(); farKey.castShadow = true; farKey.shadow.normalBias = 0; farKey.shadow.camera.layers.mask = 1;
  const ortho = (l: THREE.DirectionalLight, r: number, h: number) => { const c = l.shadow.camera; c.left = -r; c.bottom = -h; c.right = r; c.top = h; c.near = 0; c.far = DEPTH; c.updateProjectionMatrix(); };
  ortho(key, NEAR_R, NEAR_H); ortho(farKey, FAR_R, FAR_H); scene.add(key, key.target);
  // light basis for texel snapping
  const look = new THREE.Matrix4().lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), lx = new THREE.Vector3(), ly = new THREE.Vector3(), lz = new THREE.Vector3(), O = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0); look.extractBasis(lx, ly, lz);
  const SUN0 = SUN_DIR.clone(), low = new THREE.Vector3(); let dusk = 0, duskNow = 0, duskOn = false;
  /** turn a direction down (or up) to an elevation, keeping its heading */
  const sunk = (o: THREE.Vector3, from: THREE.Vector3, el: number) => { const h = Math.hypot(from.x, from.z), c = Math.cos(el); return o.set(from.x / h * c, Math.sin(el), from.z / h * c); };
  const sunEl = (d: number) => Math.asin(SUN0.y) * (1 - d);
  function sunset() {
    if (dusk === duskNow) return;
    duskNow = dusk;
    if (dusk) sunk(SUN_DIR, SUN0, sunEl(dusk)); else SUN_DIR.copy(SUN0);
    const k = Math.min(1, dusk / .72);
    sky.sink(k * k * (3 - 2 * k));
    look.lookAt(SUN_DIR, O, UP); look.extractBasis(lx, ly, lz); farDue = true;
  }
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const place = (l: THREE.DirectionalLight, p: THREE.Vector3, r: number, h: number, res: number) => {
    const tx = 2 * r / res, ty = 2 * h / res, a = Math.round(p.dot(lx) / tx) * tx, b = Math.round(p.dot(ly) / ty) * ty, c = p.dot(lz);
    l.target.position.set(0, 0, 0).addScaledVector(lx, a).addScaledVector(ly, b).addScaledVector(lz, c); l.position.copy(l.target.position).addScaledVector(SUN_DIR, 132);
    l.updateMatrixWorld(true); l.target.updateMatrixWorld(true); return tmp2.set(a, b, c);
  };
  const farAt = new THREE.Vector3(1e9, 0, 0), farAbc = new THREE.Vector3(); let farDue = true, farAge = 0;
  const farLights = [farKey];
  const smRender = (renderer.shadowMap as any).render as (l: any[], s: any, c: any) => void;
  (renderer.shadowMap as any).render = (l: any[], s: any, c: any) => { const sm = renderer.shadowMap; if (s !== scene || !sm.needsUpdate) return;
    smRender.call(sm, l, s, c); if (farDue) { sm.needsUpdate = true; smRender.call(sm, farLights, s, c); farDue = false; }
    U.unkSunMap.value = key.shadow.map?.depthTexture ?? null;
    U.unkFarShadow.value = farKey.shadow.map?.depthTexture ?? null;
    U.unkSunMatrix.value.copy(key.shadow.matrix); U.unkFarMatrix.value.copy(farKey.shadow.matrix);
    sm.needsUpdate = false;
  };
  function shadows() {
    const p = tmp.copy(focus); p.y = 0.8; const n = place(key, p, NEAR_R, NEAR_H, tier.shadow); const nx = n.x, ny = n.y, nz = n.z;
    farAge++;
    if (farDue || farAt.distanceToSquared(focus) > 25 || !cached && farAge > 45) { farAt.copy(focus); const q = tmp.copy(focus); q.y = 1; const f = place(farKey, q, FAR_R, FAR_H, tier.far); farAbc.copy(f); farDue = true; farAge = 0; }
    const s = NEAR_R / FAR_R, t = NEAR_H / FAR_H; U.unkFarS.value.set(s, t, 1);
    U.unkFarO.value.set(0.5 - 0.5 * s + (nx - farAbc.x) / (2 * FAR_R), 0.5 - 0.5 * t + (ny - farAbc.y) / (2 * FAR_H), (farAbc.z - nz) / DEPTH);
    renderer.shadowMap.needsUpdate = true;
  }

  // ── image based light: the painted sky over dark wet ground
  scene.environment = environment ?? bakeEnv(renderer).texture;
  scene.environmentIntensity = 0.85;


  const mirror = new Mirror(renderer, scene), ripples = new Ripples(renderer, quality === 'low'); if (quality === 'low') smallPool();
  const post = new FX.Post(renderer); if (import.meta.env.DEV) (window as any).POST = post;
  const vol = { density: 1, sun: 1, ambient: 1, noise: 1, height: 1.6 };

  // ── targets and dynamic resolution
  const pool: Targets[] = [], pacing = new Pacing(), timer = new GpuTimer(gl);
  const stats = { fps: 60, gpuMs: 0, cpuMs: 0, scale: 1, calls: 0, tris: 0, strain: 0, resizes: 0 }, passMs = timer.passes;
  let T: Targets, outW = 2, outH = 2, forced: number | null = opts.scale ?? null, tick = 0;
  let steps = STEPS, frameNo = 0, profile = false, warming = false, cached = false;
  let floor = 1, lastSize = 0, pressure = 0;
  const effects = { ao: 0, vol: 0 };
  let base = 1, avg = 1000 / 60, last = 0;
  function pick() {
    // Keep lines intact even when the viewport is smaller than the cap.
    // After the last distinct size, trade samples and mirror cadence instead.
    pressure = forced === null ? Math.max(0, pacing.index - lastSize) : 0;
    effects.ao = pressure ? Math.min(tier.ao, 1) : tier.ao;
    effects.vol = pressure ? Math.max(4, Math.floor(tier.vol * .62)) : tier.vol;
    const s = Math.max(floor, (forced ?? steps[Math.min(lastSize, pacing.index)]) * base);
    const w = Math.max(16, Math.round(outW * s / 2) * 2), h = Math.max(16, Math.round(outH * s / 2) * 2);
    let t: Targets | undefined;
    for (const candidate of pool) if (candidate.w === w && candidate.h === h) { t = candidate; break; }
    if (t === T && t) return;
    if (!t) {
      t = new Targets(w, h, tier); pool.push(t);
      t.used = tick + 1;
      if (pool.length > steps.length) {
        const o = pool.reduce((a, b) => a.used < b.used ? a : b, pool[0]);
        if (o !== t) { pool.splice(pool.indexOf(o), 1); o.dispose(); }
      }
    }
    t.used = ++tick; T = t; post.resetHistory(); U.unkView.value.x = 1 / w; U.unkView.value.y = 1 / h; stats.scale = w / outW;
  }
  // A sidebar or a dragged edge changes the size on every frame. New buffers for each of them froze the picture:
  // meanwhile the old ones are drawn into the new shape, and are replaced once the size has been quiet for a moment.
  let settle = 0;
  function reshape() {
    if (!pool.length) { resize(); return; }
    camera.aspect = (canvas.clientWidth || field.width) / Math.max(1, canvas.clientHeight || field.height); camera.updateProjectionMatrix();
    clearTimeout(settle); settle = window.setTimeout(resize, 180);
  }
  function resize() {
    clearTimeout(settle);
    const pr = Math.min(opts.pixelRatio ?? window.devicePixelRatio, 2);
    let w = Math.max(2, Math.round((canvas.clientWidth || field.width) * pr)), h = Math.max(2, Math.round((canvas.clientHeight || field.height) * pr));
    const k = Math.min(1, Math.sqrt((quality === 'low' ? 1500000 : quality === 'ultra' ? 8294400 : 4608000) / (w * h)));
    w = Math.round(w * k); h = Math.round(h * k);
    if (w === outW && h === outH && pool.length) { camera.aspect = w / h; camera.updateProjectionMatrix(); return; }
    const soft = pool.length > 0 && Math.abs(w * h / (outW * outH) - 1) < .35 && steps.length > pacing.index;
    stats.resizes++; outW = w; outH = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    base = Math.min(1, Math.sqrt((tier.cap * tier.cap * 16 / 9) / (outW * outH)));
    floor = Math.min(1, (quality === 'low' ? 540 : 720) / Math.min(w, h));
    base = Math.max(base, floor);
    lastSize = 0;
    while (lastSize + 1 < steps.length && base * steps[lastSize] > floor + .001) lastSize++;
    for (const p of pool) p.dispose(); pool.length = 0; pacing.reset(soft); pick();
  }
  function setQuality(q: Quality) {
    stats.strain = 0; pacing.reset(); quality = q; tier = q === 'low' ? phone : TIERS[q]; steps = q === 'low' ? MOBILE : STEPS;
    key.shadow.mapSize.set(tier.shadow, tier.shadow); farKey.shadow.mapSize.set(tier.far, tier.far);
    farDue = true; farAge = 1e9; mirror.setScale(tier.mirror);
    for (const p of pool) p.dispose(); pool.length = 0; resize();
    if (cached) layers();
  }
  function adapt(now: number, dt: number) {
    // Prefer the RAF delta (which includes missed vsyncs). Differences
    // between two submit times also contain CPU scheduling jitter.
    const ft = dt > 0 ? dt * 1000 : now - last; last = now;
    if (ft <= 0 || ft > 250) return;
    avg += (ft - avg) * .08; stats.fps = 1000 / avg;
    if (forced === null && (pacing.index >= lastSize || pacing.futile > 0)) stats.strain = ft > 19.5 && !(timer.ms > 0 && timer.ms < 10) ? Math.min(9000, stats.strain + ft) : Math.max(0, stats.strain - ft * .12);
    if (forced === null && pacing.sample(ft, timer.ms, lastSize + 2)) pick();
  }
  function begin(label: string) { if (profile && !warming) timer.start(label, frameNo); }
  function end() { if (profile && !warming) timer.end(); }

  const grade = { exposure: 1, saturation: 1, vignette: 1, fade: 0, dof: 0, focus: 8, warmth: 0, blur: 0, flash: 0, night: 0 }, g = { ...grade };
  let mood = 0, moodT = 0; const lastCam = new THREE.Vector3(), calm = new THREE.Color(1, 0.735, 0.43), burnt = new THREE.Color(1, 0.585, 0.25), ember = new THREE.Color(1, 0.42, 0.13), fv = new THREE.Vector3();
  function air(dt: number) { // sky, sunlight and haze change together
    const cp = camera.matrixWorld.elements, jump = fv.set(cp[12], cp[13], cp[14]).distanceTo(lastCam) > 14; lastCam.copy(fv);
    if (moodT !== mood) { moodT = jump ? mood : mood > moodT ? Math.min(1, moodT + dt / 4) : Math.max(0, moodT - dt / 4); if (jump) sky.hurry(); }
    const k = moodT * moodT * (3 - 2 * moodT), d = Math.min(dusk, 1);
    U.unkFogP.value.w = k;
    // Fraction of the solar disc above the horizon. No upward ray at night.
    const horizon = THREE.MathUtils.smoothstep(SUN_DIR.y, -.027, .027);
    key.color.copy(calm).lerp(burnt, k).lerp(ember, d);
    key.intensity = (6.4 + .9 * k) * (1 - .5 * d) * horizon;
    U.unkSolar.value.copy(key.color).multiplyScalar(key.intensity / 6.4);
    scene.environmentIntensity = (1 - .18 * k) * (1 - .38 * d);
    for (let i = 0; i < 4; i++) { const f = FEET[i], v = U.unkFeet.value[i]; if (!f || !f.mesh.visible || !f.mesh.parent?.visible) { v.w = 0; continue; } const m = f.ankle.matrixWorld.elements, l = f.r * 0.45; const d = Math.hypot(m[8], m[10]) || 1; v.set(m[12] + m[8] / d * l, m[14] + m[10] / d * l, m[13] - f.rest - f.mesh.parent!.position.y, f.r); }
  }
  // Layer 4 is the animated cast, 6 the static world. On mobile the
  // cached wide map supplies static shadows even inside the near cascade.
  // Keep the default non-instanced shadow shader hot when switching between
  // props and their repeated neighbours. Respect authored shadow materials.
  const instanceDepth = new THREE.MeshDepthMaterial();
  // Sharing Three's default distance material between skin, instances and
  // ordinary props rebuilds its program parameters on every cube face.
  const skinDistance = new THREE.MeshDistanceMaterial();
  const instanceDistance = new THREE.MeshDistanceMaterial();
  function layers() {
    const world = scene.getObjectByName('world');
    cached = !!world;
    const mobile = cached && quality === 'low';
    const lamp = world?.getObjectByProperty('isPointLight', true) as THREE.PointLight | undefined;
    const fireFace = lamp?.shadow.getFrustum();
    const bound = new THREE.Sphere();
    for (const child of scene.children) child.traverse(o => {
      if ((o as THREE.Light).isLight) { o.layers.enable(1); o.layers.enable(4); return; }
      // The skins normally bypass frustum culling: their positions are
      // animated on the GPU. For each face of the small fire cube only,
      // test a conservative reach about the pelvis instead of skinning both
      // characters six times. Bones are already in world space.
      if (fireFace && (o as THREE.SkinnedMesh).isSkinnedMesh && o.castShadow) {
        const hips = (o as THREE.SkinnedMesh).skeleton.bones[1];
        const reach = child.name === 'player' ? 1.48 : 3.2;
        o.frustumCulled = true;
        o.intersectsFrustum = f => {
          if (f !== fireFace) return true;
          bound.center.setFromMatrixPosition(hips.matrixWorld); bound.radius = reach;
          return fireFace.intersectsSphere(bound);
        };
      }
      if (child === world) {
        if (o.castShadow && (o.layers.isEnabled(0) || o.layers.isEnabled(1))) o.layers.enable(6);
        // Reuse the cheap planted-shaft stand-in in the mobile mirror.
        // It has a separate bit to stay out of the animated shadow map.
        if ((o as THREE.InstancedMesh).isInstancedMesh && o.castShadow && o.layers.isEnabled(1)) o.layers.enable(7);
        if ((o as THREE.InstancedMesh).isInstancedMesh && o.matrixAutoUpdate) {
          o.updateMatrix(); o.matrixAutoUpdate = false;
        }
      } else if (o.layers.isEnabled(1) || o.castShadow) o.layers.enable(4);
      const mat = (o as THREE.Mesh).material;
      if (o.castShadow && mat && !Array.isArray(mat) && !mat.alphaTest && !mat.alphaToCoverage && !mat.clipShadows && !('displacementMap' in mat && mat.displacementMap)) {
        const instanced = (o as THREE.InstancedMesh).isInstancedMesh;
        if (instanced && !o.customDepthMaterial) o.customDepthMaterial = instanceDepth;
        if (lamp && !o.customDistanceMaterial && o.layers.test(lamp.shadow.camera.layers)) {
          if (instanced) o.customDistanceMaterial = instanceDistance;
          else if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.customDistanceMaterial = skinDistance;
        }
      }
      // The two of them stand in front of nearly everything: drawn first, they spare the marsh behind them its shading.
      if (/^(boss|player|cloth-)/.test(child.name) && mat && !Array.isArray(mat) && !mat.transparent && !o.renderOrder) o.renderOrder = -5;
    });
    farKey.shadow.camera.layers.set(cached ? 6 : 0);
    key.shadow.camera.layers.set(mobile ? 4 : 0);
    U.unkStaticNear.value = mobile ? 1 : 0; mirror.castOnly(mobile);
  }
  const frame: FX.FrameIn = { camera, near: key, far: farKey, tier, vol, g, time: 0, dt: 0, begin, end, fx };
  function render(dt: number, time: number) {
    const t0 = performance.now(); frameNo++;
    if (!warming) { timer.poll(stage.onGpuTime); stats.gpuMs = timer.ms; adapt(t0, dt); }
    renderer.info.reset();
    if (Math.abs(grade.focus / g.focus - 1) > 0.2) { g.dof = grade.dof; g.exposure = grade.exposure; } // a hard cut: lens and stop belong to the new picture from its first frame
    U.unkTime.value = time; const k = 1 - Math.exp(-dt * 14); for (const n in g) (g as any)[n] += ((grade as any)[n] - (g as any)[n]) * k;
    g.fade = grade.fade; g.flash = grade.flash; g.focus = grade.focus; U.unkWarm.value = g.warmth;
    camera.updateMatrixWorld(); U.unkView.value.z = camera.near; U.unkView.value.w = camera.far;
    // One update serves both cameras and the feet contact uniforms.
    scene.updateMatrixWorld(); scene.matrixWorldAutoUpdate = false;
    sunset(); air(dt);
    if (!profile && !warming) timer.start('frame', frameNo);
    begin('sky'); sky.update(dt); sky.irradiance(dt); ripples.update(dt, focus); end();
    shadows();
    renderer.shadowMap.needsUpdate = false;
    bindSight();
    begin('mirror');
    if (pressure < 2 || mirror.activeStrike || !(frameNo & 1) || !U.unkMirrorOn.value || farDue) mirror.render(camera, outW * base * .8, outH * base * .8);
    mirror.activeStrike = false;
    end();
    renderer.shadowMap.needsUpdate = true;
    bindSight(camera);
    begin('scene'); renderer.setRenderTarget(T.main); renderer.clear(true, true, false); renderer.render(scene, camera); end();
    scene.matrixWorldAutoUpdate = true;
    U.unkDepth.value = T.main.depthTexture; U.unkScene.value = T.main.texture;
    frame.tier = effects; frame.time = time; frame.dt = dt; post.frame(T, frame);
    if (!profile && !warming) timer.end();
    renderer.setRenderTarget(null); stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles; stats.cpuMs += (performance.now() - t0 - stats.cpuMs) * 0.1;
  }
  // The ghost ranks first appear in the second phase. Do not put them
  // through the title's full forward / shadow pass. Draw a few hidden
  // meshes per field frame using the same camera, depth state and target.
  let ranks: THREE.Object3D | undefined, home: THREE.Object3D | undefined;
  let nextRank = -1, submitted = false, rankPass: THREE.WebGLRenderTarget | undefined;
  function warmArena() {
    if (!ranks || !home) return true;
    if (nextRank < 0) {
      if (!submitted) {
        submitted = true;
        const previous = renderer.getRenderTarget();
        rankPass = new THREE.WebGLRenderTarget(8,8,{type:THREE.HalfFloatType});
        renderer.setRenderTarget(rankPass);
        if(renderer.extensions.has('KHR_parallel_shader_compile')) {
          void renderer.compileAsync(ranks,camera,scene).then(()=>{nextRank=0;});
        } else { renderer.compile(ranks,camera,scene); nextRank=0; }
        renderer.setRenderTarget(previous);
      }
      return false;
    }
    const prev = renderer.getRenderTarget(), until = performance.now()+3;
    renderer.setRenderTarget(rankPass!);
    for (let n=0; n<3 && nextRank<ranks.children.length; n++) {
      const child = ranks.children[nextRank++] as THREE.Mesh<THREE.InstancedBufferGeometry>;
      const count=child.geometry.instanceCount;
      child.geometry.instanceCount=1;
      renderer.render(child,camera);
      child.geometry.instanceCount=count;
      if (performance.now()>=until) break;
    }
    renderer.setRenderTarget(prev);
    if (nextRank<ranks.children.length) return false;
    rankPass!.dispose(); rankPass=undefined;
    home.add(ranks); ranks=home=undefined;
    performance.mark('arena-ready');
    return true;
  }
  async function warmup(onProgress?: (f: number) => void) {
    await (scene.getObjectByName('standard-bearer')?.userData.ready as Promise<unknown> | undefined)?.catch?.(() => {});
    resize(); layers(); warming = true;
    const step = async (f: number) => { onProgress?.(f); await new Promise(r => setTimeout(r)); };
    if(import.meta.env.PROD && environment) {
      ranks=scene.getObjectByName('host');
      home=ranks?.parent??undefined;
      if(home)ranks!.removeFromParent();
    }
    const off: THREE.Object3D[] = [], hid: THREE.Object3D[] = [], masked: THREE.Object3D[] = [];
    const keep = grade.dof, normal=T, tiny = new Targets(256,160,tier);
    const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
    try {
      // Layer-zero masks on landmarks and the hidden skin holders matter.
      for (const s of [scene, fx]) s.traverse(o => {
        if (!o.layers.mask && (o as THREE.Mesh).isMesh) { o.layers.enable(0); masked.push(o); }
        if (o.frustumCulled) { o.frustumCulled = false; off.push(o); }
        if (!o.visible) { o.visible = true; hid.push(o); }
      });
      T=tiny;
      await step(.05);
      renderer.setRenderTarget(T.main);
      const solid=parallel ? renderer.compileAsync(scene,camera) : renderer.compile(scene,camera);
      renderer.setRenderTarget(T.comp);
      const effects=parallel ? renderer.compileAsync(fx,camera) : renderer.compile(fx,camera);
      const programs = parallel ? post.compile(T) : undefined;
      performance.mark('compile-sent');
      finishUploads();
      let i=0, yieldAt=performance.now()+4;
      for(const map of initialMaps) {
        renderer.initTexture(map); i++;
        if(performance.now()>=yieldAt) {await step(.08+.35*i/initialMaps.size);yieldAt=performance.now()+4;}
      }
      initialMaps.clear();
      performance.mark('maps');
      await Promise.all([solid,effects,programs]);
      await step(.48);
      sky.warm(); grade.dof = g.dof = 0; render(1 / 60, 0);
      await step(.7);
      // Only the lens and final grading passes change between these draws.
      grade.dof = g.dof = 1; post.frame(T,frame);
    } finally {
      grade.dof = g.dof = keep;
      for (const o of off) o.frustumCulled = true;
      for (const o of hid) o.visible = false;
      for (const o of masked) o.layers.disable(0);
      renderer.setRenderTarget(null);T=normal;tiny.dispose();post.resetHistory();
    }
    // Preallocate every adaptive target before entering combat.
    if (forced === null) for (let i = lastSize; i > 0; --i) {
      pacing.index = i; pick(); T.dofTargets();
      for (const rt of T.all()) renderer.initRenderTarget(rt);
      await step(.7+.16*(1-i/lastSize));
    }
    pacing.reset(); pick(); farDue = true;
    T.dofTargets();
    for (const rt of T.all()) renderer.initRenderTarget(rt);
    await step(.9);
    render(1 / 60, .03); await step(.95);
    // No synchronous gl.finish. The driver can drain the queue while the
    // browser composites the opening camera and delivers input.
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(fence) {
      gl.flush();
      while(gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED) await new Promise(r=>setTimeout(r,4));
      gl.deleteSync(fence);
    }
    stats.cpuMs = 0; warming = false; last = performance.now(); onProgress?.(1);
  }
  const stage: StageX = {
    renderer, scene, camera, fx, key, mirror, ripples, sky, vol, focus, grade, stats, passMs, pacing, setQuality, resize, reshape, render, warmup, warmArena, get renderId() { return frameNo; }, get quality() { return quality; },
    setMood(m) { if (duskOn) return; if (m !== mood) { mood = m; sky.setMood(m); } },
    setDusk(d) { if (d === null) { if (!duskOn) return; duskOn = false; dusk = 0; duskNow = -1; sky.evening(null); mood = 0; moodT = 0; return; } if (!duskOn) { duskOn = true; sky.evening(sunk(low, SUN0, sunEl(0.72))); } dusk = Math.min(1.6, Math.max(0, d)); },
    setScale(s) { forced = s; if (T) pick(); }, dispose() { for (const p of pool) p.dispose(); timer.dispose(); instanceDepth.dispose(); instanceDistance.dispose(); skinDistance.dispose(); renderer.dispose(); },
  };
  Object.defineProperty(stage, 'profile', { get: () => profile, set: v => { profile = v; } });
  setQuality(quality); return stage;
}

export function bakeEnv(renderer: THREE.WebGLRenderer) {
    const s = new THREE.Scene(); const g = new THREE.SphereGeometry(10, 48, 32);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vP;\n#include <unk_sky>\n#include <unk_fill>\nvoid main(){ vec3 d=normalize(vP); vec3 c=unkSkyR(vec3(d.x,max(d.y,.004),d.z)); 
        vec3 rd=vec3(d.x,abs(d.y),d.z); vec3 ground=mix(unkPeat(unkIrradiance(vec3(0.,1.,0.))),unkSkyR(rd),unkWet(abs(d.y))); c=mix(ground,c,smoothstep(-.03,.02,d.y)); gl_FragColor=vec4(c,1.); }` });
    s.add(new THREE.Mesh(g, m)); const p = new THREE.PMREMGenerator(renderer); const rt = p.fromScene(s, 0.012, 0.1, 100); p.dispose(); g.dispose(); m.dispose(); return rt;
  }
