import type { survey } from './world.ts';
import type { Soil } from './groundbake.ts';
import type { noiseMaps } from './material.ts';

export interface Plan {
  grid: {position:Float32Array;index:Uint32Array;start:number[]};
  survey: ReturnType<typeof survey>;
  soil: Soil;
  noise: ReturnType<typeof noiseMaps>;
  ranks: Float32Array;
  horizon: Uint16Array<ArrayBuffer>;
}
export let prepared: Plan | undefined;
export function usePlan(plan: Plan) { prepared = plan; }
export async function loadPlan(quality:string) {
  const tier=quality==='low'||quality==='medium'?quality:'high';
  const url='assets/world/site-'+tier+'.bin';
  const {hasAsset,requestAsset}=await import('../core/assets.ts');
  if(!hasAsset(url)) return;
  const [res,codec]=await Promise.all([requestAsset(url),import('./planCodec.ts')]);
  if(!res.ok)throw Error('Survey unavailable');
  usePlan(await codec.decode(await res.arrayBuffer()));
  performance.mark('survey');
}
