import { loadEnvironment } from './render/envCache.ts';
import { loadPlan } from './world/plan.ts';
import { stopReader } from './core/meshReader.ts';
import { selectWorld } from './core/assets.ts';
import { fitScreen, field, phoneSession } from './core/screen.ts';
import { Input } from './game/input.ts';
import { Game } from './game/flow.ts';
import { autoQuality, dress, makeActor, makeSound, makeStage, makeUi, makeVfx, makeWorld, missing } from './game/wiring.ts';
import { TEXT } from './game/text.ts';
import { save } from './game/store.ts';
import { flushUi, ui } from './game/uiState.ts';

const next = () => new Promise<void>(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
export async function boot(earlySound?: Awaited<ReturnType<typeof makeSound>>, initialQuality?: 'low'): Promise<Game> {
  const canvas = document.getElementById('view') as HTMLCanvasElement, L = ui.loading; L.line = TEXT.loading[Math.floor(Math.random() * TEXT.loading.length)];
  fitScreen(canvas, save.settings.flipScreen);
  if (!document.getElementById('opening')) phoneSession();
  // Add independent progress from concurrent tasks, even when they finish
  // out of order. Leave the last 1% for the synchronous handoff.
  const share = (weight: number) => {
    let done = 0;
    return (f: number) => {
      const value = Math.min(1,f);
      if (value <= done) return;
      L.progress = Math.min(.99, L.progress + (value - done) * weight);
      done = value;
      flushUi();
    };
  };
  performance.mark('boot');
  const soundReady = earlySound ? Promise.resolve(earlySound) : makeSound();
  // Safari uses the trusted event, not the subsequent animation frame,
  // to decide whether playback may begin or resume after an interruption.
  void soundReady.then(sound => {
    // Silent simulator QA still exercises the real decode and unlock path.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('mute')) (sound as { output?: AudioNode }).output?.disconnect();
    const ctx = (sound as { ctx?: AudioContext }).ctx;
    let started = false;
    const resume = () => {
      if (document.hidden || (started && (!ctx || ctx.state === 'running'))) return;
      started = true;
      void sound.unlock().catch(() => {});
    };
    addEventListener('touchend', resume, true);
    addEventListener('keydown', resume, true);
    addEventListener('focus', () => { if (started) resume(); });
    ctx?.addEventListener('statechange', () => { if (started && String(ctx.state) === 'interrupted') resume(); });
  });
  const uiReady = makeUi(document.getElementById('ui')!);
  const want = save.settings.quality && save.settings.quality !== 'auto' ? save.settings.quality : undefined, q = new URLSearchParams(location.search).get('q') as any;
  const quality = initialQuality || q || want || autoQuality();
  const actors = Promise.all([makeActor('player'), makeActor('boss')]);
  const audio = soundReady.then(s => s.load(share(.19))).catch(e => console.warn('sound', e)).then(() => performance.mark('audio'));
  const auto = await quality;
  selectWorld(auto === 'low');
  const prepared=share(.09);
  const survey=loadPlan(auto).then(()=>prepared(1));
  const probe=loadEnvironment(auto);
  if (import.meta.env.PROD) void import('./world/world.ts').catch(() => {});
  await uiReady; share(.04)(1); performance.mark('ui');
  await probe;
  const stage = await makeStage(canvas, auto); share(.10)(1); performance.mark('stage'); await next();
  const sound = await soundReady;
  const [player, boss] = await actors;
  stage.scene.add(player.root, boss.root);
  // Start network/decode before the synchronous world bake monopolises JS.
  const dressed = share(.16);
  const equipment = dress(stage, player, boss, dressed);
  await next(); // let the dynamic module enqueue its geometry requests
  await survey;
  performance.mark('assembling');
  const world = await makeWorld(stage); performance.mark('world'); share(.13)(1); await next();
  const outfit = await equipment; stopReader(); dressed(1); if ((world as any).weaponAnchor) outfit.cairn?.((id: string) => (world as any).weaponAnchor(id));
  const vfx = await makeVfx(stage); const game = new Game({ stage, world, player, boss, vfx, sound, input: new Input(canvas), dress: outfit, auto });
  stage.resize(); field.onResize(() => ((stage as any).reshape ?? stage.resize)()); share(.03)(1); await next();
  performance.mark('actors');
  game.title(); ui.screen = 'loading';
  // Settle once under the loader, including the cold cloth solver.
  // Establish the first pose and world buckets without forcing a cold
  // synchronous draw ahead of compileAsync.
  const render = stage.render;
  try { stage.render = () => {}; game.frame(1 / 60); } finally { stage.render = render; }
  let pauseAt=performance.now()+5;
  for (let i = 0; i < 30; i++) {
    outfit.step?.(1 / 60);
    if(performance.now()>pauseAt){await next();pauseAt=performance.now()+5;}
  }
  outfit.present?.(1); performance.mark('warmup');
  const warm = share(.25);
  await Promise.all([audio, stage.warmup(f => { performance.mark('warm-' + f); warm(f); })]);
  performance.mark('prepared'); L.progress = 1; flushUi(); ui.screen = 'title'; ui.fade = 1;
  if (missing.length) console.log('stand-ins for: ' + missing.join(', '));
  let last = performance.now();
  document.addEventListener('visibilitychange', () => { last = performance.now(); });
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if ((window as any).MANUAL || document.hidden) { last = now; return; }
    const dt = (now - last) / 1000; last = now;
    if (game.state === 'field' && !game.paused) stage.warmArena?.();
    game.frame(Math.max(0, dt));
  };
  requestAnimationFrame(loop); (window as any).game = game; return game;
}
if (!(window as any).DEV_BOOT) boot().then(() => { (window as any).READY = true; }, e => { console.error(e?.stack ?? e); ui.loading.line = 'The field could not be raised on this machine.'; flushUi(); });
