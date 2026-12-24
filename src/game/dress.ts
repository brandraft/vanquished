// Bodies, weapons and cloth on the skeletons. Anything not sculpted yet is a mannequin.
import * as THREE from 'three';
import type { Actor, Stage } from '../core/types.ts';
import type { WeaponId } from '../rig/skeleton.ts';
import { loadModel, type Model } from '../render/model.ts';
import { addMannequin, addWeaponStandins } from '../rig/mannequin.ts';
import type { Dress } from './wiring.ts';
import { createCloth, createWind, type Cloth } from '../cloth/index.ts';
const WEAPON_FILES: [WeaponId, 'player' | 'boss'][] = [['standard', 'boss'], ['bossSword', 'boss'], ['sword', 'player'], ['shield', 'player'], ['greatsword', 'player'], ['bladeR', 'player'], ['bladeL', 'player'], ['flask', 'player']];
const base = import.meta.env.BASE_URL + 'assets/models/';
export async function dressActors(stage: Stage, player: Actor, boss: Actor, onProgress?: (f: number) => void): Promise<Dress> {
  let n = 0; const total = 2 + WEAPON_FILES.length, small = stage.quality === 'low' || matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700; const load = async (names: string[], bones?: THREE.Bone[]): Promise<Model | null> => { let m: Model | null = null; for (const f of names) { try { m = await loadModel(base + f + '.umsh', { bones, lo: small, quality: stage.quality }); break; } catch { /* next */ } } onProgress?.(++n / total); return m; };
  const [bodyB, bodyP, ...arms] = await Promise.all([load(['boss', 'boss_pre'], boss.bones), load(['player', 'player_pre'], player.bones), ...WEAPON_FILES.map(([w]) => load([w, w + '_pre']))]);
  const wear = (a: Actor, m: Model | null) => { if (!m) { addMannequin(a as any); a.root.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = o.receiveShadow = true; o.layers.enable(1); } }); return; } m.mesh.frustumCulled = false; a.root.add(m.mesh); };
  wear(boss, bodyB); wear(player, bodyP); const pool = new Map<WeaponId, THREE.Object3D>();
  const hold = new THREE.Group(); // stand-ins for weapons that have no sculpt yet
  for (const a of [boss, player]) { addWeaponStandins(a as any); }
  WEAPON_FILES.forEach(([w], i) => { const m = arms[i]; if (m && w === 'standard') m.material.defines!.UNK_EDGE = ''; if (m && w === 'shield') m.material.defines!.UNK_ARM = ''; /* its spearhead has a ground edge too */ for (const a of [boss, player]) { const o = a.weaponObject(w); if (m) { for (const c of [...o.children]) o.remove(c); const mesh = a === (WEAPON_FILES[i][1] === 'boss' ? boss : player) ? m.mesh : new THREE.Mesh(m.mesh.geometry, m.mesh.material); if (mesh !== m.mesh) { mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(1); mesh.customDepthMaterial = m.mesh.customDepthMaterial; } o.add(mesh); } else o.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = c.receiveShadow = true; c.layers.enable(1); } }); } pool.set(w, player.weaponObject(w)); }); void hold;
  // cloth: one failure must not cost the game its actors
  const cl: Cloth[] = [], wind = createWind(1); let bossCloth: Cloth[] = [], level = 1; const sew = (k: 'banner' | 'tabard' | 'mantle' | 'cloak', a: Actor) => { try { const c = createCloth(k, a, stage); cl.push(c); return c; } catch (e) { console.warn('cloth', k, (e as Error).message); return null; } };
  const cut = async (kind: Parameters<typeof sew>[0],actor: Actor) => {
    const start=performance.now();
    const piece=sew(kind,actor);
    performance.measure('cloth:'+kind,{start});
    if(performance.now()-start>3) await new Promise(r=>setTimeout(r,0));
    return piece;
  };
  const flag = await cut('banner', boss), flagP = await cut('banner', player);
  bossCloth = [await cut('tabard', boss), await cut('mantle', boss)].filter(c => !!c);
  const cloak = await cut('cloak', player), tide: { value: number }[] = []; let tide0 = 0;
  cloak?.mesh.traverse(o => { const u = ((o as THREE.Mesh).material as { u?: { ckWet?: { value: number } } } | undefined)?.u?.ckWet; if (u && !tide.includes(u)) { tide.push(u); tide0 = u.value; } });
  for (const [a, f] of [[boss, flag], [player, flagP]] as const) if (f) a.weaponObject('standard').traverse(o => { if (o.name === 'standin-banner' || (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'PlaneGeometry') o.visible = false; });
  const mats = [bodyB].filter(Boolean).map(m => m!.material); let bound = true;
  return {
    update() { bodyB?.select?.(stage.camera, stage.quality); bodyP?.select?.(stage.camera, stage.quality); },
    step(dt) { wind.level += (level - wind.level) * 0.01; wind.update(dt); for (const c of cl) c.fixedUpdate(dt, wind); },
    present(al) { for (const c of cl) c.present(al); },
    resetCloth(restart = false) {
      if (restart) { wind.t = 0; wind.level = level = 1; wind.update(0); }
      for (const c of cl) c.reset();
    },
    passOn(v) { flag?.setVisible(!v); if (v && flag && flagP) flagP.sims[0].adopt(flag.sims[0]); },
    wind(l) { level = l; },
    soak(k) { cloak?.sims[0].soak(k); for (const u of tide) u.value = tide0 + k * 2.8; /* how far up from the hem it is dark */ },
    dissolve(f) { for (const c of bossCloth) { c.dissolve(f); c.setVisible(f < 1); } for (const m of mats) m.u.uDissolve.value = f; boss.root.traverse(() => {}); if (!mats.length) boss.root.visible = f < 1; if (bodyB) bodyB.mesh.visible = f < 1; /* the sword stays where he laid it */ },
    bind(on) { if (on !== bound) { bound = on; bodyB?.setPart('rope', on); } },
    cairn(anchor) { for (const w of ['sword', 'shield', 'greatsword', 'bladeR', 'bladeL'] as WeaponId[]) { const a = anchor(w), src = pool.get(w); if (!a || !src || a.children.length) continue; for (const c of src.children) { const k = c.clone(); k.traverse(o => { if ((o as THREE.Mesh).isMesh) { const s = o as THREE.Mesh; s.castShadow = s.receiveShadow = true; s.layers.enable(1); } }); a.add(k); } } },
  };
}
