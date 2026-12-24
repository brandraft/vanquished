// The first frame is the game's own title camera, before loading Three.js.
// No request for user input is discarded during the handoff to the live scene.
import { field, fitScreen, phoneSession } from './core/screen.ts';
import { canHold, hold } from './core/hold.ts';
import { preloadAsset, preloadPhone, requestAsset } from './core/assets.ts';
import { save } from './game/store.ts';
import { onUi } from './game/uiState.ts';
import { logotype } from './ui/logotype.ts';
import { createSound } from './audio/index.ts';
import './ui/ui.css';
import './ui/opening.css';
import still from './ui/vigil.webp';

const canvas = document.getElementById('view') as HTMLCanvasElement;
fitScreen(canvas, save.settings.flipScreen);
phoneSession();
const shell = canvas.parentElement!;
const front = document.createElement('div');
front.id = 'opening';
front.innerHTML = `<img alt="" fetchpriority="high" src="${still}">
<div class="uk"><div class="title on">${logotype()}
<div class="press"><span>${field.touch ? 'Touch the screen' : 'Press any button'}</span></div>
<div class="prog" role="progressbar" aria-label="Loading"><b></b></div></div></div>`;
shell.append(front);
const prompt = front.querySelector('span')!;
const progress = front.querySelector<HTMLElement>('.prog')!;
const bar = progress.querySelector('b')!;
let start = false;
function update(f: number) {
  bar.style.transform = 'scaleX(' + f + ')';
  progress.setAttribute('aria-valuenow', String(Math.round(100 * f)));
}
const unsubscribe = onUi(s => update(.04 + .96 * s.loading.progress));
let sound: ReturnType<typeof createSound> | undefined;
try {
  sound = createSound({chosen:()=>start});
  if (new URLSearchParams(location.search).has('mute')) sound.output.disconnect();
} catch { /* boot provides a silent fallback */ }
// The head of the authored score plays through the same limiter as the
// game. Never start the full title track over it when boot finishes.
let cue:AudioBuffer|undefined, voice:AudioBufferSourceNode|undefined, volume:GainNode|undefined;
function firstBar() {
  if (!start || !cue || !sound || sound.state==='title' || voice || actions.signal.aborted) return;
  const {ctx,output}=sound;
  voice=ctx.createBufferSource(); voice.buffer=cue;
  volume=ctx.createGain(); volume.gain.setValueAtTime(0,ctx.currentTime);
  volume.gain.linearRampToValueAtTime((save.settings.master??.9)*(save.settings.music??.8),ctx.currentTime+1.5);
  voice.connect(volume).connect(output); voice.start();
  performance.mark('first-bar',{detail:{audioTime:ctx.currentTime}});
}
const actions = new AbortController();
let openingDecode: Promise<void> | undefined;
if(sound) {
  const ctx=sound.ctx;
  void requestAsset('assets/audio/first.m4a').then(r=>r.arrayBuffer()).then(ab=>{
    if (actions.signal.aborted) return;
    openingDecode = ctx.decodeAudioData(ab).then(buf=>{
      cue=buf; firstBar();
    }).catch(()=>{ /* the complete title still loads */ });
  }).catch(()=>{ /* a late or unavailable opening must never block play */ });
  const mix=sound.music;
  sound.music=state=>{
    if (state==='title' && voice && !actions.signal.aborted) return;
    if (state!=='title' && voice && volume && sound) {
      const now=sound.ctx.currentTime;
      const level = volume.gain.value;
      volume.gain.cancelScheduledValues(now);
      volume.gain.setValueAtTime(level, now);
      volume.gain.setTargetAtTime(0,now,.48); voice.stop(now+3);
      voice=undefined; volume=undefined; cue=undefined;
      sound.music=mix;
    }
    mix(state);
  };
}
function play(e: Event) {
  // The first press takes mouse and screen at once: by the end of the loading the browser has forgotten it.
  if (canHold() && (e as PointerEvent).pointerType !== 'touch' && e.type !== 'touchend' && (e as KeyboardEvent).code !== 'Escape') void hold(canvas, save.settings.fullScreen ?? true);
  if (start) {
    if (sound && sound.ctx.state !== 'running') void sound.unlock().catch(() => {});
    return;
  }
  start = true;
  prompt.textContent = '';
  front.classList.add('chosen');
  void sound?.unlock().catch(() => {});
  firstBar();
}
for (const event of ['pointerdown','keydown','touchend']) addEventListener(event, play, { signal: actions.signal });

async function launch() {
  const image = front.querySelector('img')!;
  await Promise.all([image.decode(), document.fonts.load('600 14px "Garamond UK"')]).catch(() => {});
  await new Promise(requestAnimationFrame);
  performance.mark('opening');
  update(.04);
  // Give the art the first round trip. Begin the remaining requests in parallel
  // with module evaluation and shader setup, then the score in play order.
  (window as any).DEV_BOOT = true;
  const main = import('./main.ts');
  // Start the small executable chunks ahead of large texture requests.
  // These promises share the module cache with the boot-time imports.
  void Promise.all([
    import('./render/stage.ts'), import('./render/vfx.ts'), import('./render/detect.ts'),
    import('./game/dress.ts'), import('./rig/actor.ts'), import('./ui/index.ts'),
  ]).catch(() => { /* boot reports module failures */ });
  const q = new URLSearchParams(location.search).get('q') || save.settings.quality;
  const phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const low = q === 'low' || ((!q || q === 'auto') && phone);
  if (low) {
    preloadAsset('assets/world/probe-low.bin','high');
    preloadAsset('assets/world/site-low.bin','high');
    preloadAsset('assets/world/field.bin','high');
  }
  else if (q && q !== 'auto') preloadAsset('assets/world/world.bin','high');
  preloadAsset('assets/audio/sfx.json'); preloadAsset('assets/audio/music.json');
  preloadAsset('assets/world/host.bin');
  if (low) preloadPhone();
  const { boot } = await main;
  const game = await boot(sound,low ? 'low' : undefined);
  actions.abort(); unsubscribe();
  // Wait only for a decode already in flight, never for the network.
  if (openingDecode) await openingDecode;
  cue=undefined;
  update(1);
  game.fade(0, 0);
  game.p.input.any = false;
  if (start) game.begin(true);
  else game.t = .6;
  // The opening dissolves over the first frames of the wake. When the
  // player has not tapped yet, reveal the same title camera in motion.
  shell.classList.add('arrived');
  front.classList.add('away');
  setTimeout(() => { front.remove(); shell.classList.remove('arrived'); }, 800);
  (window as any).READY = true;
  try { sessionStorage.removeItem('again'); } catch { /* private mode */ }
  performance.mark('live');
}
launch().catch(error => {
  console.error(error);
  actions.abort(); unsubscribe();
  // Start over once by itself. A second failure is shown with its reason.
  try { if (!sessionStorage.getItem('again')) { sessionStorage.setItem('again', '1'); location.reload(); return; } sessionStorage.removeItem('again'); } catch { /* private mode */ }
  prompt.textContent = 'The field could not be raised. Tap to retry.';
  const why = document.createElement('small');
  why.style.cssText = 'display:block;margin-top:8px;font-size:10px;letter-spacing:0;text-transform:none;opacity:.6';
  why.textContent = String(error).slice(0, 160); prompt.append(why);
  addEventListener('pointerdown', () => location.reload(), { once: true });
});
