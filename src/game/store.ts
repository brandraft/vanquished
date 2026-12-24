import type { Settings, WeaponClassId } from './uiState.ts';
export interface Save { best: number | null; deaths: number; weapon: WeaponClassId | null; seen: Record<string, 1>; wins: number; settings: Partial<Settings>; /** automatic tier after a slow fight, and when */ eased?: { q: 'low' | 'medium' | 'high'; at: number } }
const K = 'unkneeling.v1';
export const save: Save = { best: null, deaths: 0, weapon: null, seen: {}, wins: 0, settings: {} };
try { Object.assign(save, JSON.parse(localStorage.getItem(K) ?? '{}')); } catch {}
export function persist() { try { localStorage.setItem(K, JSON.stringify(save)); } catch {} }
