import { readWorld } from '../core/meshReader.ts';
// Reads public/assets/world/world.bin (written by tools/worldpack.mjs). The file is asked for as soon as this module loads.
import * as THREE from 'three';
import type { Marks } from './places.ts';

interface Meta { poles: { name: string; len: number; kin: string; /** centre of the wood by height, see poles.ts */ heart: number[][] }[]; marks: Record<string, Marks>; heaps: Record<string, number[][]> }
const url = `${import.meta.env.BASE_URL}assets/world/world.bin`, res = await fetch(url); if (!res.ok) throw new Error(`${url}: ${res.status}`);
const {buf,base,parts,meta:raw,dir}=await readWorld(await res.arrayBuffer());
const meta:Meta=raw;
const cache = new Map<string, THREE.BufferGeometry>();
export { meta };
export const has = (name: string) => name in dir;
export function geo(name: string): THREE.BufferGeometry {
  let g = cache.get(name); if (g) return g; const d = dir[name]; if (!d) throw new Error('not in the pack: ' + name); const [n, m] = d; g = new THREE.BufferGeometry();
  const {position,loc,sphere}=parts[name];
  g.setAttribute('position', new THREE.BufferAttribute(position,3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + d[16], n * 4), 4, true)); g.setAttribute('surf', new THREE.BufferAttribute(new Uint8Array(buf, base + d[17], n * 4), 4, false)); g.setAttribute('loc', new THREE.BufferAttribute(loc,3)); g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(buf, base + d[18], m) : new Uint16Array(buf, base + d[18], m), 1)); g.boundingSphere=new THREE.Sphere(new THREE.Vector3().fromArray(sphere),sphere[3]); g.name = name; cache.set(name, g); return g;
}
