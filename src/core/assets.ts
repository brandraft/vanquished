import { readModel } from './meshReader.ts';
// The release map contains only assets reachable from the current bakes.
// Paths stay relative to the document for deployment under an arbitrary prefix.
declare const __RELEASE_FILES__: Record<string, string> | undefined;
const files = typeof __RELEASE_FILES__ === 'undefined' ? undefined : __RELEASE_FILES__;
let low = false;
export function selectWorld(phone: boolean) { low = phone; }
const key = (url: string) => url.split('?')[0].replace(/^\.?\//, '');
export const hasAsset = (url: string) => !!files?.[key(url)];
export function assetURL(url: string) {
  if (!files) return url;
  const name = key(url);
  const result = files[low && name === 'assets/world/world.bin' ? 'assets/world/field.bin' : name];
  if (!result) throw new Error('Missing release asset: ' + url);
  return result;
}

// One lost connection must not end the game. The body is read inside the
// attempt, because a transfer can also break after its headers arrived.
type Got = Pick<Response, 'ok' | 'status' | 'arrayBuffer' | 'blob' | 'json'>;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function get(url: string, priority: RequestPriority): Promise<Got> {
  for (let n = 0; ; n++) try {
    const res = await fetch(url, n ? { priority: 'high', cache: 'reload' } : { priority });
    if (res.status >= 500) throw Error(url + ': ' + res.status);
    const body = await res.arrayBuffer(), type = res.headers.get('content-type') ?? '';
    return { ok: res.ok, status: res.status, arrayBuffer: async () => body, blob: async () => new Blob([body], { type }), json: async () => JSON.parse(new TextDecoder().decode(body)) };
  } catch (e) { if (n === 4) throw Error(url + ': ' + e); await wait(250 * 2 ** n); }
}

// Start big requests without waiting for the renderer and its dependent modules.
// Transfer ownership of the response on first read. Never keep a second body.
const early = new Map<string, Promise<Got>>();
export function preloadAsset(path: string, priority: RequestPriority = 'auto') {
  const url = assetURL(path);
  if (early.has(url)) return;
  const request = get(url, priority);
  early.set(url, request);
  void request.catch(() => early.delete(url));
}
export function requestAsset(path: string) {
  const url = assetURL(path);
  const request = early.get(url);
  if (request) { early.delete(url); return request; }
  return get(url, /\.m4a$/.test(url) && !/\/(sfx|title|amb|ir|approach)-/.test(url) ? 'low' : 'auto');
}

// Decode normal and mask maps as each body arrives. Native bitmap decode
// can proceed while the mesh worker fills positions and index buffers.
const maps=new Map<string,Promise<ImageBitmap>>();
async function bitmap(path:string) {
  const response=await requestAsset(path);
  if(!response.ok)throw Error(path+': '+response.status);
  const blob=await response.blob(),decode=()=>createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
  return decode().catch(()=>wait(200).then(decode)).catch(e=>{throw Error(path+': '+e);});
}
export function readBitmap(path:string) {
  const k=key(path),ready=maps.get(k);
  if(ready)maps.delete(k);
  return ready??bitmap(path);
}
const geometry=new Map<string,ReturnType<typeof readModel>>();
export async function readGeometry(path:string) {
  const k=key(path),ready=geometry.get(k);
  if(ready){geometry.delete(k);return ready;}
  const response=await requestAsset(path);
  if(!response.ok) throw Error(path+': '+response.status);
  return readModel(await response.arrayBuffer(),k.split('/').pop()!);
}
export function preloadPhone() {
  const names = Object.keys(files ?? {});
  for (const path of names) {
    if (!path.startsWith('assets/models/')) continue;
    if (path.endsWith('_lo.webp')) {
      const pending=bitmap(path);
      maps.set(path,pending);
      void pending.catch(()=>maps.delete(path));
      continue;
    }
    if (!path.endsWith('.umsh') || /_lod[12]\.umsh$/.test(path)) continue;
    const lod = [1,2].map(n => path.replace('.umsh', '_lod' + n + '.umsh')).find(hasAsset);
    const file=lod || path, pending=readGeometry(file);
    geometry.set(file,pending);
    void pending.catch(()=>geometry.delete(file));
  }
}
