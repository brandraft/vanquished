import {locate} from './locate.ts';
// Sound runtime: sprite SFX with positional voices, ambience beds, gapless music with a sample-accurate transition -> phase 2.
// Music is rendered by tools/audio3, effects by tools/audio. Every file opens with a marker pulse, so the decoder's own delay is measured, not assumed.
import type { Cue, Sound, Vec3 } from '../core/types.ts';
import { LAYOUT } from '../core/types.ts';

export type MusicState = Parameters<Sound['music']>[0];
type TrackId = Exclude<MusicState, 'none'> | 'gate';
interface SfxManifest { mark: number; sfx: Record<string, { g: number; v: [number, number][] }>; amb: Record<string, [number, number]>; ir: [number, number] }
interface TrackInfo { file: string; at: number; loop: [number, number] | null; end: number; parts: [header: number, headerLength: number, start: number, end: number][] }
interface MusicManifest { mark: number; tracks: Partial<Record<TrackId, TrackInfo>> }
interface Loaded { buf: AudioBuffer; off: number }           // off = decoder delay: file time + off = buffer time
interface Playing { id: TrackId; g: GainNode; when: number; next: number; cursor: number; until: number; busy: boolean }
interface Voice { id: string; src: AudioBufferSourceNode; end: number; pri: number; g: GainNode }

const BASE = `${import.meta.env.BASE_URL}assets/audio/`;
/** [max simultaneous, priority, reverb send, music duck 0..1]. Everything else: [3, 1, 0.16, 0] */
const RULE: Record<string, [number, number, number, number]> = {
  parryHit: [2, 6, 0.5, 0.65], crit: [2, 5, 0.3, 0.5], guardBreak: [2, 5, 0.25, 0.35], slam: [3, 5, 0.36, 0.6], stomp: [2, 4, 0.3, 0.35], plant: [1, 6, 0.5, 0.6],
  shockwave: [2, 4, 0.35, 0.4], bossRoar: [1, 6, 0.5, 0.35], bossShout: [1, 4, 0.4, 0.15], bossGrunt: [1, 3, 0.3, 0], bossPain: [1, 4, 0.35, 0], bossInhale: [1, 3, 0.25, 0],
  hostCall: [1, 5, 0.6, 0.2], bossHitPlayer: [2, 5, 0.22, 0.35], blockHeavy: [2, 4, 0.25, 0.25], staggerHit: [1, 5, 0.4, 0.4], groundHitL: [2, 3, 0.25, 0.1],
  drag: [1, 1, 0.14, 0], footPlayer: [3, 0, 0.08, 0], footBoss: [4, 2, 0.2, 0], swingXL: [3, 3, 0.18, 0], swordPull: [1, 4, 0.35, 0.1], ropeTear: [1, 4, 0.3, 0.1], ghostSpear: [6, 2, 0.35, 0],
  fallen: [1, 6, 0.5, 0], vigilEnded: [1, 6, 0.6, 0], motes: [1, 4, 0.6, 0], phase2: [1, 5, 0.4, 0], crow: [2, 0, 0.7, 0], uiMove: [2, 6, 0, 0], uiSelect: [2, 6, 0.12, 0], uiBack: [2, 6, 0, 0],
};
/** a key sound clears the ground: running voices of lower priority drop to this factor */
const CLEAR: Record<string, number> = { parryHit: 0.18, crit: 0.4, slam: 0.4, plant: 0.3, guardBreak: 0.4, bossHitPlayer: 0.45, bodyfall: 0.5, stomp: 0.55, shockwave: 0.6 };
const DEF: [number, number, number, number] = [3, 1, 0.16, 0];
const FLAT = new Set(['uiMove', 'uiSelect', 'uiBack', 'fallen', 'vigilEnded', 'motes', 'phase2', 'heal']);   // no position
const SILENT = new Set(['choir', 'silence']);                                                               // handled by music / ambience
const ALIAS: Record<string, string> = { splash: 'splashS' };
const AMB: Record<MusicState, [wind: number, marsh: number]> = { gate: [.4, .3], none: [0.25, 0.25], title: [0.35, 0.3], approach: [0.5, 0.6], phase1: [0.3, 0.2], transition: [0.35, 0.05], phase2: [0.28, 0.06], victory: [0.12, 0.6], ending: [0.2, 0.45], fallen: [0.35, 0.25] };
const MAX_VOICES = 36;

export interface SoundX extends Sound {
  /** 'hrtf' costs more CPU; default is chosen from the device */
  spatial: 'equalpower' | 'HRTF';
  readonly state: MusicState;
  /** seconds since the first bar of the current track, for syncing visuals. -1 when nothing plays */
  musicTime(): number;
  readonly ctx: AudioContext;
  /** final mix, e.g. for a MediaStream recorder */
  readonly output: AudioNode;
}

export function createSound(staged?: {chosen:()=>boolean}): SoundX {
  // The release has a long, safe approach before the first combat cue.
  let loadingArena=false, ready=true;
  let remaining: [string,TrackId][]=[];
  function warmArena() {
    if(!loadingArena && remaining.length){
      loadingArena=true;
      // Leave the mixer playable if audio is unavailable. As with the
      // main bank, a broken soundtrack must not strand someone at a gate.
      void Promise.allSettled(remaining.map(async ([file,id])=>{
        const res=await fetch(BASE+file);
        if(!res.ok)throw Error(file);
        bytes.set(id,await res.arrayBuffer());
        await prime(id);
      })).then(results=>{
        for(const result of results) if(result.status==='rejected')console.warn('music unavailable',result.reason);
        ready=true; remaining=[];
        performance.mark('score-ready');
      });
    }
    return ready;
  }
  const Ctx: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx({ latencyHint: 'interactive' });
  const mobile = /iP(hone|ad|od)|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  try { const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) s.type = 'playback'; } catch { /* older browsers */ }

  // graph: music -> duck \
  //        ambience ------ master -> safety compressor -> out
  //        sfx + reverb --/
  const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const safety = ctx.createDynamicsCompressor(); safety.threshold.value = -5; safety.ratio.value = 10; safety.attack.value = 0.002; safety.release.value = 0.14; safety.knee.value = 4; safety.connect(ctx.destination);
  const door = gain(1, safety), master = gain(1, door), musicVol = gain(1, master), duck = gain(1, musicVol), sfxVol = gain(1, master), amb = gain(1, sfxVol);
  const verb = ctx.createConvolver(), verbIn = gain(1, verb); verb.normalize = true; verb.connect(gain(0.9, sfxVol));

  const vol = { master: 1, music: 1, sfx: 1 };
  const ramp = (p: AudioParam, v: number, tc: number) => p.setTargetAtTime(v, ctx.currentTime, tc);
  const volumes = {
    get master() { return vol.master; }, set master(v: number) { vol.master = v; ramp(master.gain, v, 0.02); },
    get music() { return vol.music; }, set music(v: number) { vol.music = v; ramp(musicVol.gain, v, 0.02); },
    get sfx() { return vol.sfx; }, set sfx(v: number) { vol.sfx = v; ramp(sfxVol.gain, v, 0.02); },
  };

  let sm: SfxManifest | null = null, mm: MusicManifest | null = null, sprite: Loaded | null = null, beds: Loaded | null = null;
  const bytes = new Map<TrackId, ArrayBuffer>();

  // ── loading
  // Only the opening 145 ms are needed. Keep the full native audio
  // buffer in its context and correlate the pulse on a separate thread.
  let marker:Worker|undefined, seq=0, idle=0;
  const tasks=new Map<number,(off?:number)=>void>();
  function delay(buf:AudioBuffer,mark:number) {
    const sr=buf.sampleRate, x=buf.getChannelData(0).subarray(0,Math.ceil(.15*sr));
    if(!staged || !globalThis.Worker)return locate(x,sr,mark);
    clearTimeout(idle);
    if(!marker){
      marker=new Worker(new URL('./marker.worker.ts',import.meta.url),{type:'module'});
      marker.onmessage=({data:{id,off}})=>{
        tasks.get(id)?.(off); tasks.delete(id);
        if(!tasks.size)idle=window.setTimeout(()=>{marker?.terminate();marker=undefined;},30000);
      };
      marker.onerror=()=>{
        for(const resolve of tasks.values())resolve();
        tasks.clear(); marker?.terminate(); marker=undefined;
      };
    }
    return new Promise<number>(resolve=>{
      const id=++seq;
      tasks.set(id,off=>resolve(off??locate(x,sr,mark)));
      marker!.postMessage({id,x:x.slice(),sr,mark});
    });
  }
  // phones decode music at 32 kHz: a third less memory, inaudible for this score
  const musicDecoder = typeof OfflineAudioContext !== 'undefined' ? new OfflineAudioContext(2, 1, mobile ? 32000 : 48000) : ctx;
  const decode = async (ab: ArrayBuffer, music: boolean, mark: number): Promise<Loaded> => {
    const c = music ? musicDecoder : ctx;
    const buf = await new Promise<AudioBuffer>((ok, no) => { const p = c.decodeAudioData(ab, ok, no); p?.catch?.(no); });
    return { buf, off: await delay(buf, mark) };
  };
  // One short decode at a time. Keep entry points handy, and let Web
  // Audio release the remaining windows as soon as their nodes end.
  const pinned = new Map<string, Promise<Loaded | undefined>>();
  let queue = Promise.resolve();
  function piece(id: TrackId, index: number, keep = false): Promise<Loaded | undefined> {
    const key = id + '/' + index, found = pinned.get(key);
    if (found) return found;
    const bank = bytes.get(id), part = mm?.tracks[id]?.parts[index];
    if (!bank || !part || !mm) return Promise.resolve(undefined);
    const mark = mm.mark;
    const job = queue.then(async () => {
      const [head, n, start, end] = part;
      const ab = new Uint8Array(n + end - start);
      ab.set(new Uint8Array(bank, head, n));
      ab.set(new Uint8Array(bank, start, end - start), n);
      return decode(ab.buffer, true, mark);
    }).catch(e => { console.warn('music window', id, index, e); return undefined; });
    queue = job.then(() => {});
    if (keep) pinned.set(key, job);
    return job;
  }
  async function prime(id: TrackId) {
    // The opening can hand us any point in its first 28 s. The banner
    // can interrupt either round of phase one on any beat.
    const count = id === 'approach' ? 5 : id === 'title' ? 2 : 1;
    for (let i = 0; i < count; i++) await piece(id, i, true);
  }
  /** never rejects: a game without sound is better than no game */
  async function load(onProgress?: (f: number) => void): Promise<void> { try { await loadAll(onProgress); } catch (e) { console.warn('sound unavailable:', e); onProgress?.(1); } }
  async function loadAll(onProgress?: (f: number) => void): Promise<void> {
    const v = Date.now().toString(36);
    const json = async (n: string) => { const r = await fetch(`${BASE}${n}?${v}`); if (!r.ok) throw new Error(n); return r.json(); };
    const [a, b] = await Promise.all([json('sfx.json') as Promise<SfxManifest>, (json('music.json') as Promise<MusicManifest>).catch(() => null)]);
    const names: [string, TrackId | null][] = [['sfx.m4a', null], ['amb.m4a', null], ['ir.m4a', null]];
    if (b) for (const [id, t] of Object.entries(b.tracks)) {
      if (staged && id !== 'approach' && (id !== 'title' || staged.chosen())) {
        remaining.push([t.file,id as TrackId]); ready=false;
      } else names.push([t.file,id as TrackId]);
    }
    // Let the browser assemble each response in native memory. Start its
    // decode as soon as it lands, overlapping world generation and the other
    // downloads. Keep the AAC banks instead of holding the whole PCM score.
    sm = a; mm = b;
    let done = 0;
    const files = await Promise.all(names.map(async ([n, id]) => {
      const r = await fetch(BASE + n); if (!r.ok) throw new Error(n);
      const ab = await r.arrayBuffer(); onProgress?.(.95 * ++done / names.length);
      if (!id) return decode(ab, false, a.mark);
      bytes.set(id, ab);
      await prime(id);
      return null;
    }));
    const s = files[0]!, m = files[1]!, r = files[2]!;
    sprite = s; beds = m;
    const sr = ctx.sampleRate, n = Math.floor(a.ir[1] * sr), ir = ctx.createBuffer(2, n, sr), i0 = Math.round((a.ir[0] + r.off) * sr);
    for (let c = 0; c < 2; c++) ir.copyToChannel(r.buf.getChannelData(c).subarray(i0, i0 + n), c);
    verb.buffer = ir;
    onProgress?.(1);
    startBeds(); if (want !== 'none' && !cur.length) begin(want);
  }

  // ── ambience
  const bedGain: Record<string, GainNode> = {};
  let firePan: PannerNode | null = null, fireOn = false;
  function loopBed(name: string, to: AudioNode, v: number): GainNode | null {
    if (!sm || !beds) return null; const [s, l] = sm.amb[name]; const src = ctx.createBufferSource(); src.buffer = beds.buf; src.loop = true; src.loopStart = s + beds.off; src.loopEnd = s + l + beds.off; const g = gain(v, to); src.connect(g); src.start(0, src.loopStart + Math.random() * l * 0.8); return g;
  }
  function startBeds() {
    if (bedGain.wind) return; const w = loopBed('wind', amb, 0), m = loopBed('marsh', amb, 0); if (w && m) { bedGain.wind = w; bedGain.marsh = m; } bedMix(2); if (fireOn) startFire();
  }
  function bedMix(tc: number) { const [w, m] = AMB[want]; if (bedGain.wind) { ramp(bedGain.wind.gain, w, tc); ramp(bedGain.marsh.gain, m, tc); } }
  function startFire() {
    fireOn = true; if (firePan || !beds) return; firePan = ctx.createPanner(); firePan.panningModel = 'equalpower'; firePan.refDistance = 2.2; firePan.rolloffFactor = 1.5; place(firePan, [LAYOUT.fire.x, 0.4, LAYOUT.fire.z]); firePan.connect(amb); const g = loopBed('fire', firePan, 0); if (g) ramp(g.gain, 0.85, 0.9);
  }
  // a crow now and then, far off, never during the loud parts
  setInterval(() => { if (ctx.state === 'running' && sprite && Math.random() < 0.3 && (want === 'title' || want === 'approach' || want === 'phase1' || want === 'fallen')) { const a = Math.random() * 6.283, d = 22 + Math.random() * 25; play('crow', [lp[0] + Math.cos(a) * d, 9, lp[2] + Math.sin(a) * d], 0.6 + Math.random() * 0.6); } }, 6500);

  // ── music. The slow pieces have bars of four seconds and share their
  // downbeats; the title and approach begin on bar five. The fight has
  // bars of three seconds.
  const bar = (id?: TrackId) => id === 'phase1' || id === 'phase2' ? 3 : 4;
  /** when phase two's first downbeat will sound, while the choir swells towards it */
  let downbeat = 0;
  const hush = gain(1, duck), cur: Playing[] = [];
  let want: MusicState = 'none', quiet = false, origin = 0;
  const span = 8, overlap = .04;
  async function pump(p: Playing) {
    if (p.busy) return;
    p.busy = true;
    try {
      const track = mm!.tracks[p.id]!;
      while (p.next < p.until && p.next < ctx.currentTime + 5) {
        const index = Math.floor(p.cursor / span), skip = p.cursor % span;
        const l = await piece(p.id, index);
        // When a tab comes back late, catch up to the transport. Never
        // shift the next boundary to compensate for a late decode.
        const when = Math.max(ctx.currentTime, p.next), end = p.next + span - skip;
        if (l && when < Math.min(end, p.until)) {
          const src = ctx.createBufferSource(), joint = gain(1, p.g);
          src.buffer = l.buf; src.connect(joint);
          const a = joint.gain;
          if (p.next > p.when) {
            a.setValueAtTime(0, when);
            a.linearRampToValueAtTime(1, Math.min(when + overlap, end));
          }
          a.setValueAtTime(1, end);
          a.linearRampToValueAtTime(0, end + overlap);
          // Six extra AAC frames settle the filter bank before the cut.
          const at = l.off + track.at + .128 + skip + (when - p.next);
          src.start(when, at, end + overlap - when);
          src.onended = () => joint.disconnect();
        }
        p.next = end;
        p.cursor = (index + 1) * span;
        if (index + 1 === track.parts.length) {
          if (!track.loop) break;
          p.cursor = track.loop[0] - track.at;
        }
      }
    } finally { p.busy = false; }
  }
  setInterval(() => {
    for (let i = cur.length - 1; i >= 0; i--) {
      const p = cur[i];
      if (p.until <= ctx.currentTime) { p.g.disconnect(); cur.splice(i, 1); }
      else if (p.next < p.until && p.next < ctx.currentTime + 5) void pump(p);
    }
  }, 250);
  function start(id: TrackId, when: number, offset = 0, fade = 0) {
    const t = mm?.tracks[id];
    if (!t || !bytes.has(id)) return;
    const g = gain(fade ? 0 : 1, id === 'approach' ? hush : duck);
    const until = t.loop ? Infinity : when + t.parts.length * span - offset;
    const p: Playing = { id, g, when, next: when, cursor: offset, until, busy: false };
    if (fade) {
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(1, when + fade);
    }
    cur.push(p); void pump(p);
    return p;
  }
  function retire(when: number, duration: number) {
    for (const p of cur) {
      if (p.until <= when) continue;
      const a = p.g.gain;
      if (p.when >= when) {
        a.cancelScheduledValues(when); a.setValueAtTime(0, when);
        p.until = when;
        continue;
      }
      // Past its own fade in, a voice stands at full level. Say so: a hold
      // without earlier events would ramp from the start of time and drop at once.
      if (when >= p.when + 1.6) {
        a.cancelScheduledValues(when); a.setValueAtTime(1, when);
      } else if (typeof a.cancelAndHoldAtTime === 'function') a.cancelAndHoldAtTime(when);
      else { const v = a.value; a.cancelScheduledValues(when); a.setValueAtTime(v, when); }
      a.linearRampToValueAtTime(0, when + duration);
      p.until = Math.min(p.until, when + duration);
    }
  }
  function begin(id: TrackId | 'none', to = 0) {
    const now = ctx.currentTime + .025;
    const current = cur.findLast(p => p.when <= now && p.until > now);
    const line = (size = bar(current?.id)) => current ? origin + Math.ceil((now - origin) / size) * size : now;
    if (id === 'none') { retire(now, to || .6); return; }
    if (id === 'transition') {
      // The dead join one after another. The swell always ends on the
      // downbeat, however long the scene leaves it: start it late enough.
      const all = (mm?.tracks.transition?.parts.length ?? 1) * span, left = Math.min(all, to || 6.2);
      retire(now, 1.2);
      downbeat = now + left;
      const choir = start(id, now, all - left, .5);
      if (choir) {
        choir.until = downbeat + .5;
        const a = choir.g.gain;
        a.setValueAtTime(1, downbeat); a.linearRampToValueAtTime(0, downbeat + .5);
      }
      origin = downbeat;
      start('phase2', downbeat);
      return;
    }
    if (id === 'phase2') {
      // The scene was skipped or cut short: the downbeat is now.
      retire(now, .12); origin = now; start(id, now); return;
    }
    if (id === 'approach' && current?.id === 'title') {
      const when = line();
      retire(when, 1.6);
      start(id, when, (when - current.when) % 64, 1.6);
      return;
    }
    if (id === 'approach' && !current && staged) {
      // The release's first.m4a starts 50 ms before the first downbeat.
      const mark = performance.getEntriesByName('first-bar').at(-1);
      if (mark) {
        const clock = (mark as PerformanceMark).detail?.audioTime;
        const elapsed = typeof clock === 'number' ? ctx.currentTime - clock : (performance.now() - mark.startTime) / 1000;
        if (elapsed < 28) {
          const offset = Math.max(0, elapsed - .05 + now - ctx.currentTime);
          origin = now - offset - 16;
          const next = start(id, now, offset);
          if (next) {
            // The boot voice decays exponentially with a .48 s constant.
            // Match its complement to keep a sustained note level.
            next.g.gain.setValueAtTime(0, now);
            next.g.gain.setTargetAtTime(1, now, .48);
          }
          return;
        }
      }
    }
    let when = id === 'phase1' || id === 'gate' ? now : line();
    if (id === 'fallen' || id === 'title') when = now;
    if (current?.id === 'fallen' && id === 'approach') when = current.until;
    // If the kneel was skipped, the standard is available much earlier.
    // Leave all 32 seconds of the final verse inside the 34.5 second shot.
    if (current?.id === 'victory' && id === 'ending') when = Math.min(current.until, line(2));
    retire(when, id === 'fallen' ? .18 : id === 'gate' ? 1.2 : .8);
    origin = when - (id === 'title' || id === 'approach' ? 16 : 0);
    start(id, when, 0, id === 'title' ? 1.5 : id === 'approach' || id === 'gate' ? 1 : 0);
  }
  let deferred = false;
  function music(state: MusicState, to = 0): void {
    if (state === want) return;
    const prev = want; want = state;
    if (staged && state === 'approach' && !deferred) {
      deferred = true;
      window.setTimeout(warmArena, 6250);
    }
    bedMix(state === 'transition' || state === 'victory' ? .3 : 1.5);
    if (state === 'phase2' && prev === 'transition' && downbeat < ctx.currentTime + .8) return;
    begin(state, to);
  }
  function dip(amount: number) {
    const now = ctx.currentTime, p = duck.gain; p.cancelScheduledValues(now); p.setTargetAtTime(1 - amount, now, 0.012); p.setTargetAtTime(1, now + 0.16 + amount * 0.25, 0.28);
  }

  // ── one-shots
  let voices: Voice[] = []; const last: Record<string, number> = {}, lastT: Record<string, number> = {};
  const lp: Vec3 = [0, 1.7, 40], lf: Vec3 = [0, 0, -1];
  let spatial: 'equalpower' | 'HRTF' = !mobile && (navigator.hardwareConcurrency ?? 4) >= 8 ? 'HRTF' : 'equalpower';
  function place(p: PannerNode, v: Vec3) { if (p.positionX) { p.positionX.value = v[0]; p.positionY.value = v[1]; p.positionZ.value = v[2]; } else p.setPosition(v[0], v[1], v[2]); }
  function play(id0: string, pos: Vec3 | null, amp: number, rate = 1): void {
    const id = ALIAS[id0] ?? id0; if (!sm || !sprite) return; const s = sm.sfx[id]; if (!s) return; const now = ctx.currentTime; if (ctx.state !== 'running') return;
    const [max, pri, send, dk] = RULE[id] ?? DEF; if (now - (lastT[id] ?? -1) < 0.022) return; lastT[id] = now;
    voices = voices.filter(v => v.end > now); const same = voices.filter(v => v.id === id); const cut = (v: Voice) => { v.g.gain.setTargetAtTime(0, now, 0.015); try { v.src.stop(now + 0.08); } catch { /* ended */ } v.end = 0; };
    if (same.length >= max) cut(same[0]); if (voices.length >= MAX_VOICES) { let w = voices[0]; for (const v of voices) if (v.pri < w.pri) w = v; if (w.pri > pri) return; cut(w); }
    let k = Math.floor(Math.random() * s.v.length); if (s.v.length > 1 && k === last[id]) k = (k + 1 + Math.floor(Math.random() * (s.v.length - 1))) % s.v.length; last[id] = k;
    const cl = CLEAR[id]; if (cl !== undefined) for (const v of voices) if (v.id !== id && (v.pri < pri || v.id === 'drag') && v.end > now + 0.05) v.g.gain.setTargetAtTime(v.g.gain.value * cl, now, 0.03);
    if (id === 'swingXL') for (const v of voices) if (v.id === 'drag') v.g.gain.setTargetAtTime(0, now, 0.09);
    const [off, dur] = s.v[k]; const src = ctx.createBufferSource(); src.buffer = sprite.buf; const r = rate * (1 + (Math.random() * 2 - 1) * (id.startsWith('ui') ? 0.01 : 0.035)); src.playbackRate.value = r;
    const g = ctx.createGain(); g.gain.value = s.g * amp * (0.93 + Math.random() * 0.14); src.connect(g); let head: AudioNode = g; const nodes: AudioNode[] = [g];
    if (pos) {
      const d = Math.hypot(pos[0] - lp[0], pos[1] - lp[1], pos[2] - lp[2]); if (d > 14) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(1400, 16000 * 14 / (d * 1.6)); head.connect(f); head = f; nodes.push(f); }
      const p = ctx.createPanner(); p.panningModel = pri >= 2 ? spatial : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 5; p.rolloffFactor = 0.8; place(p, pos); head.connect(p); p.connect(sfxVol); nodes.push(p);
      if (send) { const w = gain(send * Math.min(1.6, 0.7 + d * 0.03), verbIn); head.connect(w); nodes.push(w); }
    } else { head.connect(sfxVol); if (send) { const w = gain(send, verbIn); head.connect(w); nodes.push(w); } }
    src.start(now, off + sprite.off, dur); const v: Voice = { id, src, end: now + dur / r, pri, g }; voices.push(v); src.onended = () => { for (const n of nodes) n.disconnect(); };
    if (dk) dip(dk * Math.min(1, amp));
  }
  function cue(c: Cue): void {
    if (SILENT.has(c.id)) { if (c.id === 'silence') { ramp(amb.gain, 0.15, 0.4); setTimeout(() => ramp(amb.gain, 1, 2.5), 2500); } return; }
    if (c.id === 'kindle') startFire();
    if (held && c.id.startsWith('ui')) { click(c.id); return; }
    const boss = c.actor === 'boss'; const amp = c.power === undefined ? 1 : 0.5 + 0.5 * Math.min(1.4, Math.max(0, c.power));
    const rate = boss && (c.id === 'swingM' || c.id === 'step' || c.id === 'cloth' || c.id === 'bodyfall') ? 0.78 : 1;
    play(c.id, FLAT.has(c.id) ? null : c.pos, amp, rate);
    if (c.id === 'hitArmour' && (c.power ?? 0) > 0.6) play('hitFlesh', c.pos, 0.45);
  }

  // ── listener, unlock, page visibility
  function listener(pos: Vec3, fwd: Vec3): void {
    const d2 = (pos[0] - LAYOUT.fire.x) ** 2 + (pos[2] - LAYOUT.fire.z) ** 2;
    const near = want === 'approach' && d2 < (quiet ? 64 : 36);
    if (near !== quiet) { quiet = near; ramp(hush.gain, near ? .38 : 1, .72); }
    lp[0] = pos[0]; lp[1] = pos[1]; lp[2] = pos[2]; lf[0] = fwd[0]; lf[1] = fwd[1]; lf[2] = fwd[2]; const l = ctx.listener;
    if (l.positionX) { l.positionX.value = pos[0]; l.positionY.value = pos[1]; l.positionZ.value = pos[2]; l.forwardX.value = fwd[0]; l.forwardY.value = fwd[1]; l.forwardZ.value = fwd[2]; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    else { l.setPosition(pos[0], pos[1], pos[2]); l.setOrientation(fwd[0], fwd[1], fwd[2], 0, 1, 0); }
  }
  // A paused scene stops the sound's own clock, so choir, swell and picture go on from the same instant. The menu clicks
  // then come from a small context of their own.
  let held = false, side: AudioContext | null = null, holdT = 0;
  function hold(v: boolean): void {
    if (v === held) return; held = v; clearTimeout(holdT); const now = ctx.currentTime; door.gain.cancelScheduledValues(now);
    if (v) { door.gain.setValueAtTime(1, now); door.gain.linearRampToValueAtTime(0, now + 0.02); holdT = window.setTimeout(() => { if (held) void ctx.suspend(); }, 30); }
    else { door.gain.setValueAtTime(0, now); door.gain.linearRampToValueAtTime(1, now + 0.03); if (unlocked && !document.hidden) void ctx.resume(); }
  }
  function click(id0: string): void {
    const s = sm?.sfx[ALIAS[id0] ?? id0]; if (!s || !sprite) return; side ??= new AudioContext(); if (side.state !== 'running') void side.resume();
    const [off, dur] = s.v[0], b = side.createBufferSource(), g = side.createGain(); b.buffer = sprite.buf; g.gain.value = s.g * vol.master * vol.sfx; b.connect(g); g.connect(side.destination); b.start(0, off + sprite.off, dur);
  }
  let unlocked = false;
  async function unlock(): Promise<void> {
    unlocked = true; if (held) return; const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise<void>(r => setTimeout(r, 800))]);
  }
  document.addEventListener('visibilitychange', () => { if (!unlocked) return; if (document.hidden) void ctx.suspend(); else if (!held) void ctx.resume(); });
  addEventListener('pointerdown', () => { if (unlocked && !held && !document.hidden && ctx.state !== 'running') void ctx.resume(); }, { passive: true });

  return {
    unlock, load, cue, music, hold, listener, volumes, ctx, output: safety, warmArena,
    get spatial() { return spatial; }, set spatial(v) { spatial = v; },
    get state() { return want; },
    musicTime() { const now = ctx.currentTime; let t = -1; for (const p of cur) if (p.when <= now && now < p.until) t = now - p.when; return t; },
  };
}
