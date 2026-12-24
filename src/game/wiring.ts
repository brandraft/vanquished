import { field } from '../core/screen.ts';
import { save } from './store.ts';
// Finds the real modules and stands in for the ones that are missing, so the game always runs.
import * as THREE from 'three';
import type { Actor, Quality, Sound, Stage, Vfx, World } from '../core/types.ts';
import { LAYOUT } from '../core/types.ts';
import { StubActor } from './sim/stubActor.ts';
const mods = import.meta.glob(['../render/detect.ts', '../render/stage.ts', '../render/vfx.ts', '../world/world.ts', '../rig/actor.ts', '../rig/mannequin.ts', '../audio/index.ts', '../ui/index.ts', '../cloth/index.ts', './dress.ts']);
export const missing: string[] = [];
async function get<T = any>(path: string, name: string): Promise<T | null> { const f = mods[path]; if (!f) { missing.push(name); return null; } try { const m: any = await f(); if (m[name]) return m[name]; missing.push(name); return null; } catch (e) { console.warn('module failed', path, (e as Error).message); missing.push(name); return null; } }

export async function makeStage(canvas: HTMLCanvasElement, quality?: Quality): Promise<Stage> {
  const c = await get('../render/stage.ts', 'createStage'); if (c) return c(canvas, quality ? { quality } : {});
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(52, 1, 0.05, 400); scene.background = new THREE.Color(0x6a6258); scene.fog = new THREE.Fog(0x6a6258, 10, 90); scene.add(new THREE.HemisphereLight(0xaab0c0, 0x332a20, 1.5)); const l = new THREE.DirectionalLight(0xffd9a0, 3); l.position.set(30, 34, -89); scene.add(l);
  const s: Stage = { renderer, scene, camera, quality: 'high', setQuality() {}, resize() { const w = field.width, h = field.height; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }, async warmup() {}, render() { renderer.render(scene, camera); }, grade: { exposure: 1, saturation: 1, vignette: 0, fade: 0, dof: 0, focus: 5, warmth: 0, blur: 0, flash: 0 }, focus: new THREE.Vector3(), stats: { fps: 60, gpuMs: 0, cpuMs: 0, scale: 1, calls: 0, tris: 0 } }; s.resize(); return s; }
export async function autoQuality(): Promise<Quality> { const a = await get('../render/detect.ts', 'autoDetect'); if (a) try { const q: Quality = (await a()).quality, e = save.eased, O = ['low', 'medium', 'high', 'ultra']; return e && Date.now() - e.at < 6048e5 && O.indexOf(e.q) < O.indexOf(q) ? e.q : q; } catch {} return 'high'; }

class FlatWorld implements World { weaponAnchors: Record<string, THREE.Object3D> = {}; constructor(scene: THREE.Scene) { const g = new THREE.Mesh(new THREE.CircleGeometry(160, 48), new THREE.MeshStandardMaterial({ color: 0x2b2620, roughness: 0.6 })); g.rotation.x = -Math.PI / 2; scene.add(g); const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.04, 4.5, 5), new THREE.MeshStandardMaterial({ color: 0x14110e }), 700), M = new THREE.Matrix4(); for (let i = 0; i < 700; i++) { const a = i * 2.399, r = 24.5 + (i % 90) * 0.12; const x = Math.sin(a) * r, z = Math.cos(a) * r; M.makeTranslation(x, Math.abs(x) < 3 && z > 0 ? -9 : 2.2, z); m.setMatrixAt(i, M); } scene.add(m); }
  update() {} setFire() {} setGate() {} setWeaponTaken() {} setPhase() {}
  collide(p: { x: number; z: number }, r: number, s: { gateOpen: boolean; inArena: boolean }) { const d = Math.hypot(p.x, p.z), m = 23.2 - r; if (s.inArena && d > m) { p.x *= m / d; p.z *= m / d; } else if (!s.inArena) { if (!s.gateOpen) p.z = Math.max(p.z, LAYOUT.gate.z + 0.6 + r); p.x = Math.max(-5, Math.min(6, p.x)); p.z = Math.min(p.z, 71); } } }
export async function makeWorld(stage: Stage): Promise<World & { weaponAnchor?(id: string): THREE.Object3D }> { const c = await get('../world/world.ts', import.meta.env.PROD ? 'createWorldAsync' : 'createWorld'); if (c) try { return await c(stage); } catch (e) { console.error('world failed', e); } return new FlatWorld(stage.scene); }

/** stub bodies: capsules, so the flow can be played before the rig exists */
class CapsuleActor extends StubActor { constructor(k: 'player' | 'boss') { super(k); const h = k === 'boss' ? 3.2 : 1.7, r = k === 'boss' ? 0.5 : 0.28; this.root = new THREE.Group(); const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r), new THREE.MeshStandardMaterial({ color: 0x222222 })); m.position.y = h / 2; this.root.add(m); } override present() { this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.yaw; } }
export async function makeActor(k: 'player' | 'boss'): Promise<Actor> { const c = await get('../rig/actor.ts', 'createActor'); if (c) try { return c(k); } catch (e) { console.error('actor failed', e); } return new CapsuleActor(k); }
/** puts bodies and weapons on the skeletons: sculpted models when they exist, mannequins otherwise. Returns hooks for the ending. */
export interface Dress { dissolve(f: number): void; /** rope and chain on his right hand */ bind?(on: boolean): void; step?(dt: number): void; present?(alpha: number): void; resetCloth?(restart?: boolean): void; wind?(level: number): void; /** 0..1: how full of water his cloak hangs */ soak?(k: number): void; /** the standard changes hands: hide the one that was his */ passOn?(v: boolean): void; update?(dt: number, time: number): void; cairn?(anchor: (id: string) => THREE.Object3D | undefined): void }
export async function dress(stage: Stage, player: Actor, boss: Actor, onProgress?: (f: number) => void): Promise<Dress> { const d = await get('./dress.ts', 'dressActors'); if (d) try { return await d(stage, player, boss, onProgress); } catch (e) { console.error('dress failed', e); }
  const m = await get('../rig/mannequin.ts', 'addMannequin'), w = await get('../rig/mannequin.ts', 'addWeaponStandins'); for (const a of [player, boss]) { if (!a.bones.length) continue; m?.(a); w?.(a); a.root.traverse(o => { o.castShadow = o.receiveShadow = true; o.layers.enable(1); }); }
  return { dissolve(f) { boss.root.visible = f < 1; } }; }

export async function makeVfx(stage: Stage): Promise<Vfx> { const c = await get('../render/vfx.ts', 'createVfx'); if (c) try { return c(stage); } catch (e) { console.error('vfx failed', e); } return { cue() {}, trail() {}, ripple() {}, update() {} }; }
export async function makeSound(): Promise<Sound> { const c = await get('../audio/index.ts', 'createSound'); if (c) try { return c(); } catch (e) { console.error('sound failed', e); } return { async unlock() {}, async load(f) { f?.(1); }, cue() {}, music() {}, listener() {}, volumes: { master: 1, music: 1, sfx: 1 } }; }
export async function makeUi(root: HTMLElement) { const c = await get('../ui/index.ts', 'createUi'); if (c) c(root); }
