import { field, homeHint } from '../core/screen.ts';
// The interface. DOM + CSS + inline SVG; redraws only what changed. Game → `ui` state → here; here → uiActions.
import './ui.css';
import { meter, reticle } from './meters.ts';
import { bindGraves } from './choice.ts';
import { ui, onUi, uiActions, type ActionId, type MenuItem, type UiState } from '../game/uiState.ts';
import { TEXT } from '../game/text.ts';
import { logotype } from './logotype.ts';
import { word } from './letters.ts';
import { cloth } from './cloth.ts';
import { PLATE, SILHOUETTE, flask, glyph, key, mouse, padSheet, ring, TOUCH } from './drawings.ts';

const el = (cls: string, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
/** remembers the last value; runs fn only on change */
function on<T>(fn: (v: T, prev: T | undefined) => void) { let p: T | undefined, first = true; return (v: T) => { if (first || v !== p) { const q = p; p = v; first = false; fn(v, q); } }; }
const cls = (e: Element, c: string) => on<boolean>(v => { e.classList.toggle(c, v); });
const opacity = (e: HTMLElement) => on<number>(v => { e.style.opacity = String(v); e.style.visibility = v <= 0 ? 'hidden' : 'visible'; });
const scaleX = (e: HTMLElement) => on<number>(v => { e.style.transform = `scaleX(${v})`; });
const frac = (v: number, m: number) => Math.round(Math.max(0, Math.min(1, m > 0 ? v / m : 0)) * 2000) / 2000;
const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const ease = (v: number) => { v = clamp01(v); return v * v * (3 - 2 * v); };
const out = (v: number) => 1 - Math.pow(1 - clamp01(v), 3);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** spaced letters that can drift apart without layout. Own capitals when the alphabet has them, else the font. */
function lettering(text: string, gap: number): { html: string; own: boolean } {
  const w = word(text, gap);
  if (!w) return { own: false, html: [...text].map(c => `<span class="ch">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('') };
  return { own: true, html: w.letters.map((l, i) => { return `<svg class="ch" style="left:${((l.x - 12) / 100).toFixed(3)}em" viewBox="-12 -4 ${Math.ceil(l.w + 24)} 108" width="${Math.ceil(l.w + 24) / 100}em" height="1.08em"><path d="${l.face}"/><path class="sh" d="${l.shade}"/></svg>`; }).join('') + `<i style="display:block;width:${w.width / 100}em"></i>` };
}

const LESSON: Record<string, [ActionId | 'stamina', string][]> = {
  drink: [['flask','Drink']], lock: [['lock', 'Lock on']], stamina: [['stamina', 'Stamina']], dodge: [['dodge', 'Dodge, with a direction']], parry: [['parry', 'Parry'], ['flask', 'Drink']],
};
const STAT: ['stagger' | 'speed' | 'reach' | 'guard', string][] = [['stagger', 'Stagger'], ['speed', 'Speed'], ['reach', 'Reach'], ['guard', 'Guard']];

function controlRows(s: UiState, d: 'kbm' | 'touch'): string {
  const G = (a: ActionId) => glyph(a, d, s.padStyle), k = d === 'kbm';
  const rows: [string, string][] = k ? [
    [key('W') + key('A') + key('S') + key('D'), 'Move'], [mouse('move'), 'Camera'], [mouse('L'), 'Strike'], [key('C') + '<i>or</i>' + key('Shift') + mouse('L'), 'Heavy, hold to charge'], [mouse('R'), 'Block'], [key('V') + '<i>or</i>' + key('F'), 'Parry · Shield only'],
    [key('Space'), 'Dodge, hold to sprint'], [key('Shift'), 'Sprint'], [key('Q') + '<i>or</i>' + mouse('M'), 'Lock on'], [key('R'), 'Drink'], [key('E'), 'Interact'], [key('Esc'), 'Menu'],
  ] : [
    [G('light'), 'Strike'], [G('heavy'), 'Heavy, hold to charge'], [G('dodge'), 'Dodge, hold to sprint'], [G('block'), 'Block'], [G('parry'), 'Parry · Shield only'], [G('flask'), 'Drink'], [G('lock'), 'Lock on'], [G('interact'), 'Interact'],
  ];
  return `<div class="rows r-${d}">${rows.map(([a, b]) => `<div><span class="gs">${a}</span><span>${b}</span></div>`).join('')}</div>${k ? '' : '<p class="note">Left side moves. Drag the right side to look.</p>'}`;
}

export function createUi(root: HTMLElement): void { mountUi(root, ui); }

export function mountUi(root: HTMLElement, state: UiState = ui): () => void {
  root.style.container = 'game / size';
  const R = el('uk'); root.append(R);
  const layer = (c: string, html = '') => { const e = el(c, html); R.append(e); return e; };
  const $ = <T extends Element = HTMLElement>(q: string, from: Element = R) => from.querySelector(q) as unknown as T;

  // ── HUD
  const hud = layer('hud', `<div class="bars"><div class="bar hp"><canvas></canvas></div><div class="bar st"><canvas></canvas></div></div>
<div class="kit"><div class="fl">${flask()}<span class="n"></span></div><div class="arms"></div></div>`);
  const lock = layer('lock','<canvas></canvas>'), dot = reticle($('canvas',lock));
  const boss = layer('boss', '<div class="nm"><span></span><em></em></div><div class="bar hp"><canvas></canvas></div>');
  const item = layer('item'), msg = layer('msg'), prompt = layer('prompt');
  const skip = layer('skip', '<svg class="r" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21.500"/><circle class="p" cx="24" cy="24" r="21.500" pathLength="1"/></svg><span class="g"></span><span class="tx">Hold to skip</span>');
  // ── Touch
  const stick = layer('stick', '<svg viewBox="-70 -70 140 140"><circle class="bg" r="60"/><circle class="t" r="54"/><path class="t" d="M0-60V-52M0 60V52M-60 0H-52M60 0H52"/></svg><div class="knob"><svg viewBox="-30 -30 60 60"><circle class="kb" r="25"/><circle class="t" r="19"/></svg></div>'); stick.id = 'touch-stick';
  const touch = layer('touch', (Object.keys(TOUCH) as Exclude<ActionId, 'any'>[]).map(a => `<div class="tb t-${a}" data-act="${a}" role="button" aria-label="${a === 'light' ? 'Strike' : a}">${ring(a)}${a === 'flask' ? flask() + '<span class="n"></span>' : ''}</div>`).join(''));
  // ── Fade and everything above it
  const drawGraves = bindGraves(R,state);
  const fade = layer('fade');
  const title = layer('title', `${logotype()}<div class="press"><span></span></div><div class="rec"></div><button class="title-settings">${TEXT.settings}</button>`);
  $('.title-settings', title).addEventListener('pointerdown', e => {
    e.preventDefault();
    if (e.button === 0 && (!e.isTrusted || e.isPrimary)) uiActions.titleSettings();
  });
  const banner = layer('banner', '<div class="band"></div><div class="txt"></div>');
  const ending = layer('ending');
  const loading = layer('loading', '<svg class="ld" viewBox="-95 -40 190 250"><path class="cl"/><path class="fo"/><path class="po" d="M0-34Q3.600-24 2.600-20L.8-15V206H-.8V-15L-2.600-20Q-3.600-24 0-34ZM-56-.8H56V.8H-56Z"/></svg><p></p><div class="prog"><b></b></div>');
  const menu = layer('menu');

  // ── Setters
  const hpV = meter($('.bars .hp canvas')), stV = meter($('.bars .st canvas'),true);
  const hpW = on<number>(v => { $('.bars .hp').style.width = `calc(var(--u)*${r3(v * .042)})`; }), stW = on<number>(v => { $('.bars .st').style.width = `calc(var(--u)*${r3(v * .31)})`; });
  const flaskN = on<number>(v => { for (const n of R.querySelectorAll('.fl .n,.tb.t-flask .n')) n.textContent = String(v); for (const f of R.querySelectorAll('.fl,.tb.t-flask')) f.classList.toggle('empty', v <= 0); });
  const flaskFill = on<number>(v => { for (const f of R.querySelectorAll<SVGElement>('.fl .fill,.tb .fill')) f.style.transform = `translateY(${r3((1 - v) * 24.5)}px)`; });
  const arms = on<UiState['weapon']>(v => { $('.arms').innerHTML = v ? SILHOUETTE[v] : ''; });
  const denied = on<number>((_, p) => { if (p !== undefined) $('.bars .st').animate([{ transform: 'none', filter: 'none' }, { transform: 'translateX(-.35em)', filter: 'brightness(1.9) saturate(.4)' }, { transform: 'translateX(.25em)' }, { transform: 'none', filter: 'none' }], { duration: 260, easing: 'ease-out' }); });
  const hudOn = cls(hud, 'on'), critical = cls(hud, 'low');
  let settleAt = 0;
  const lockOn = on<boolean>(active => {
    lock.classList.toggle('on', active);
    if (active) settleAt = state.time + .25;
  });
  // The CSS fade runs in wall time. A fast retry or backgrounded page
  // may change scenes before it completes. Hide the old meter at the cut.
  const hideBoss = on<boolean>(hidden => { boss.hidden = hidden; });
  const bossOn = cls(boss, 'on'), broken = cls(boss, 'broken'), opening = cls(R, 'opening'), phase2 = cls(boss, 'p2'), bossName = on<string>(v => { $('.nm span', boss).textContent = v; });
  const bV = meter($('.bar canvas',boss)), dmgE = $('.nm em', boss);
  const dmg = on<number>(v => { if (v > 0) dmgE.textContent = String(v); dmgE.classList.toggle('on', v > 0); });
  const promptE = on<string>(v => {
    prompt.classList.toggle('on', !!v); if (!v) { prompt.removeAttribute('data-act'); return; }
    const p = state.prompt!; prompt.innerHTML = glyph(p.action, state.device, state.padStyle) + `<span>${esc(p.text)}</span>`;
    if (state.device === 'touch' && p.action !== 'any') prompt.setAttribute('data-act', p.action); else prompt.removeAttribute('data-act');
  });
  const msgE = on<string>(v => {
    msg.classList.toggle('on', !!v); if (!v) return;
    const i = TEXT.messages.indexOf(state.message!.text), les = state.message!.text === TEXT.drink ? LESSON.drink : i >= 0 ? LESSON[TEXT.lessons[i]] : undefined;
    msg.innerHTML = `<p>${esc(state.message!.text)}</p>` + (les ? `<div class="les">${les.map(([a, t]) => `<span>${a === 'stamina' ? '<i class="stm"></i>' : glyph(a, state.device, state.padStyle)}${t}</span>`).join('')}</div>` : '');
  });
  const itemE = on<string>(v => {
    item.classList.toggle('on', !!v); if (!v) return; const w = state.item!;
    item.innerHTML = `<div class="plate">${PLATE[w.id]}</div><div class="inf"><h2>${esc(w.name)}</h2><p>${esc(w.blurb)}</p><div class="stats">${STAT.map(([k, n]) => `<span>${n}</span><i>${[1, 2, 3, 4, 5].map(j => `<b class="${j <= w[k] ? 'y' : ''}"></b>`).join('')}</i>`).join('')}</div>${w.taken ? '<p class="tk">In your hands</p>' : ''}</div>`;
  });
  const skipOn = cls(skip, 'on'), skipG = on<string>(() => { $('.g', skip).innerHTML = glyph(state.skip.action, state.device, state.padStyle); if (state.device === 'touch' && state.skip.action !== 'any') skip.setAttribute('data-act', state.skip.action); else skip.removeAttribute('data-act'); });
  const skipP = on<number>(v => { $('.p', skip).style.strokeDashoffset = String(1 - v); });
  const fadeE = opacity(fade), titleOn = cls(title, 'on'), loadOn = cls(loading, 'on');
  const press = on<string>(d => { $('.press span', title).textContent = d === 'touch' ? 'touch the screen' : 'press any button'; });
  const rec = on<string>(v => { $('.rec', title).textContent = v; });
  const prog = scaleX($('.prog b', loading)), loadLine = on<string>(v => { $('p', loading).textContent = v; });
  const endE = on<string>(() => { const t = state.ending.text; ending.classList.toggle('on', !!t); if (t) ending.innerHTML = `<p>${esc(t)}</p>`; });
  const named = cls(R, 'named'), waiting = cls(R, 'waiting'), won = cls(R, 'won');
  const lockButton = $('.t-lock', touch);
  const locked = on<boolean>(v => {
    lockButton.setAttribute('aria-pressed', String(v));
    lockButton.setAttribute('aria-label', v ? 'Unlock' : 'Lock on');
  });
  const devE = on<string>(v => { R.dataset.device = v; }), touchOn = cls(R, 'touching'), promptOn = cls(R, 'has-prompt'), menuOpen = cls(R, 'menu-open'), itemOn = cls(R, 'has-item');

  // ── Banner: every value is a function of banner.t, so it can be paused, scrubbed or cut
  const band = $('.band', banner), txt = $('.txt', banner); let chars: HTMLElement[] = [], bannerKey = -1;
  const drawBanner = () => {
    const b = state.banner; if (!b) { if (bannerKey !== -1) { bannerKey = -1; banner.className = 'banner'; } return; }
    if (b.key !== bannerKey) {
      bannerKey = b.key; banner.className = `banner on ${b.kind}`;
      if (b.kind === 'area') { txt.innerHTML = `<span>${esc(b.text)}</span><i></i>`; txt.className = 'txt'; chars = []; }
      else { const l = lettering(b.text, b.kind === 'vigil' ? 48 : 62); txt.innerHTML = l.html; txt.className = 'txt ' + (l.own ? 'own' : 'font'); chars = [...txt.querySelectorAll<HTMLElement>('.ch')]; }
    }
    const t = b.t, D = Math.max(b.dur, .1);
    if (b.kind === 'area') { const a = ease(t / 1.4) * (1 - ease((t - (D - 1.4)) / 1.4)); banner.style.opacity = String(r3(a)); (txt.lastElementChild as HTMLElement).style.transform = `scaleX(${r3(out((t - .3) / 2.4))})`; return; }
    const slow = b.kind === 'vigil' ? 1.25 : 1, a = 1 - ease((t - (D - 1.1)) / 1.1);
    banner.style.opacity = String(r3(a));
    band.style.transform = `scaleY(${r3(.02 + .98 * out(t / (1.9 * slow)))})`; band.style.opacity = String(r3(ease(t / (.7 * slow))));
    txt.style.opacity = String(r3(ease((t - .55 * slow) / (1.5 * slow))));
    const d = .16 * out(t / (D * 1.05)) - .10; // em per letter, drifting outward and never quite stopping
    for (let i = 0; i < chars.length; i++) chars[i].style.transform = `translateX(${((i - (chars.length - 1) / 2) * d).toFixed(4)}em)`;
  };

  // ── Menu
  const val = (it: MenuItem) => it.kind === 'slider' ? `<div class="sl"><b></b><u></u></div>` : it.kind === 'choice' ? `<div class="ch"><s class="a"></s><span>${esc(it.options[it.value] ?? '')}</span><s></s></div>` : it.kind === 'toggle' ? `<div class="ch"><s class="a"></s><span>${it.value ? 'On' : 'Off'}</span><s></s></div>` : '';
  const spear = '<svg class="sp" viewBox="0 0 34 12"><path d="M34 6Q26 1.800 20 3.200L15 5.200H0V6.800H15L20 8.800Q26 10.200 34 6Z"/></svg>';
  let drag = -1, sent = -1, finger = -1, missed = -1, rest: { page: string; x: number; y: number; awake: boolean } | null = null;
  let rows: HTMLElement[] = [], vals: (number | boolean | null)[] = [], lastIndex = -1;
  const buildMenu = on<string>(() => {
    drag = finger = missed = -1; rest = null;
    const m = state.menu; menu.classList.toggle('on', m.page !== 'none'); lastIndex = -1; if (m.page === 'none') { rows = []; return; }
    menu.dataset.page = m.page;
    const sheet = m.page !== 'controls' ? '' : `<div class="ctl">${state.device === 'pad' ? padSheet(state.padStyle === 'ps') : state.device === 'touch' ? controlRows(state, 'touch') : controlRows(state, 'kbm') + `<div class="alt">${padSheet(state.padStyle === 'ps')}</div>`}</div>`;
    const hint = state.screen === 'title' && m.page === 'settings' && homeHint()
      ? '<p class="home-hint">For full screen: Share, Add to Home Screen</p>'
      : state.screen === 'title' && m.page === 'settings' ? '<p class="home-hint credit">Choir: VocalSet (Wilkins et al., CC BY 4.0). Orchestra: Sonatina Symphonic Orchestra (CC Sampling Plus). Movement: CMU Motion Capture Database; ACCAD, Ohio State University (CC BY 3.0).</p>' : '';
    menu.innerHTML = `<div class="col"><h1>${esc(m.title)}</h1>${sheet}<div class="its">${m.items.map((it, i) => `<div class="it ${it.kind}" data-i="${i}">${spear}<span class="lb">${esc(it.label)}</span>${val(it)}</div>`).join('')}</div>${hint}</div>`;
    rows = [...menu.querySelectorAll<HTMLElement>('.it')]; vals = m.items.map(() => null);
  });
  const drawMenu = () => {
    const m = state.menu; let sig = m.page; if (m.page !== 'none') { sig += m.title + '|' + (m.page === 'controls' ? state.device + state.padStyle : ''); for (const it of m.items) sig += it.id + it.label; } buildMenu(sig as string);
    if (m.page === 'none') return;
    menu.classList.toggle('busy', !!m.busy);
    if (m.index !== lastIndex) { rows[lastIndex]?.classList.remove('sel'); rows[m.index]?.classList.add('sel'); if (lastIndex >= 0) rows[m.index]?.scrollIntoView({ block: 'nearest' }); lastIndex = m.index; }
    m.items.forEach((it, i) => { if (it.kind === 'action' || vals[i] === it.value) return; vals[i] = it.value; const r = rows[i];
      if (it.kind === 'slider') { r.style.setProperty('--v', String(r3(it.value))); } else $('.ch span', r).textContent = it.kind === 'toggle' ? (it.value ? 'On' : 'Off') : it.options[it.value] ?? ''; });
  };
  const rowAt = (e: PointerEvent) => {
    const row = (e.target as Element).closest<HTMLElement>('.it');
    if (!row || state.menu.page !== menu.dataset.page) return -1;
    const i = Number(row.dataset.i);
    return rows[i] === row ? i : -1;
  };

  const slide = (e: PointerEvent) => {
    if (state.menu.items[drag]?.kind !== 'slider') return;
    const b = $('.sl', rows[drag]).getBoundingClientRect();
    const v = Math.round(clamp01(field.fraction(e, b)) * 20) / 20;
    if (v !== sent) { sent = v; uiActions.menuSet(drag, v); }
  };
  menu.addEventListener('pointermove', e => {
    if (e.pointerId === missed) missed = -1;
    if (drag >= 0) { if (e.pointerId === finger) slide(e); return; }
    if (e.pointerType === 'touch' || e.buttons) return;
    // A menu that opens under a resting mouse sends a move as well. Only a hand that moves chooses.
    if (!rest || rest.page !== state.menu.page) { rest = { page: state.menu.page, x: e.clientX, y: e.clientY, awake: false }; return; }
    if (!rest.awake && Math.hypot(e.clientX - rest.x, e.clientY - rest.y) < 4) return;
    rest.awake = true;
    const i = rowAt(e);
    if (i >= 0 && i !== state.menu.index) uiActions.menuHover(i);
  });
  menu.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (drag >= 0 || e.button !== 0) return;
    // A finger may already be on the stick. Only the destructive answer
    // needs a fresh contact after every other thumb has lifted.
    if (state.menu.page === 'confirm' && e.isTrusted && !e.isPrimary) return;
    const i = rowAt(e), it = state.menu.items[i];
    if (!it) {
      // A viewport change between down and up can displace the initial
      // touch onto the backdrop. Only Resume can accept a missed tap.
      if (e.pointerType === 'touch' && state.menu.page === 'pause') missed = e.pointerId;
      return;
    }
    const target = e.target as Element;
    if (it.kind === 'slider') {
      uiActions.menuHover(i);
      if (!target.closest('.sl')) return;
      drag = i; finger = e.pointerId; sent = -1;
      if (e.isTrusted) menu.setPointerCapture(finger);
      slide(e);
    } else if (it.kind === 'choice' && target.closest('s.a')) {
      uiActions.menuSet(i, (it.value + it.options.length - 1) % it.options.length);
    } else uiActions.menuPick(i);
  });
  const drop = (e: PointerEvent) => {
    if (e.pointerId === finger) drag = finger = -1;
    if (e.pointerId !== missed) return;
    missed = -1;
    if (e.type === 'pointerup' && state.menu.page === 'pause' && state.menu.items[0]?.id === 'resume' &&
        rows[0]?.contains(document.elementFromPoint(e.clientX, e.clientY))) uiActions.menuPick(0);
  };
  menu.addEventListener('lostpointercapture', drop);
  menu.addEventListener('pointerup', drop);
  menu.addEventListener('pointercancel', drop);

  // ── Cloth, only on the quiet screens, 30 Hz
  let clothT = -1; const lc = $<SVGPathElement>('.ld .cl', loading), lf = $<SVGPathElement>('.ld .fo', loading);
  const drawCloth = (t: number, a: SVGPathElement, b: SVGPathElement, wind: number) => { if (Math.abs(t - clothT) < .03) return; clothT = t; const c = cloth(t, wind); a.setAttribute('d', c.edge); b.setAttribute('d', c.folds); };

  // ── Idle fade of the HUD
  let sum = NaN, awake = -99;
  const draw = () => {
    const s = state, play = s.screen === 'play', open = s.menu.page !== 'none';
    devE(s.device); menuOpen(open); drawGraves();
    // bars
    hpW(s.hpMax); stW(s.staminaMax); hpV(frac(s.hp, s.hpMax),frac(s.hpLag, s.hpMax)); stV(frac(s.stamina, s.staminaMax),frac(s.staminaLag, s.staminaMax));
    flaskN(s.flasks); flaskFill(s.flasksMax ? Math.max(0, s.flasks / s.flasksMax) : 0); arms(s.weapon); denied(s.staminaDenied);
    if (s.hud.combat) sum = -1;
    else {
      const now = s.hp + s.stamina * 7 + s.flasks * 1e4 + (s.weapon ? s.weapon.charCodeAt(0) * 1e5 : 0);
      if (now !== sum) { sum = now; awake = s.time; }
    }
    hudOn(play && s.hud.visible && (s.hud.combat || s.hp < s.hpMax || s.time - awake < 3.5)); critical(s.hp > 0 && s.hp < s.hpMax * .25);
    // lock
    lockOn(play && s.lock.on); if (s.lock.on) dot.draw(s.lock, s.time < settleAt ? (settleAt - s.time) * 4 : 0, s.boss.stance === 'broken' ? .55 + .45 * Math.sin(s.time * 11) : 0);
    if (s.prompt?.action === 'light' && s.lock.on) { prompt.style.setProperty('--lx', s.lock.x.toFixed(0) + 'px'); prompt.style.setProperty('--ly', s.lock.y.toFixed(0) + 'px'); }
    // boss
    const b = s.boss; hideBoss(!b.visible && !s.hud.combat && s.hp > 0); bossOn(play && b.visible); if (b.visible) { bossName(b.name); bV(frac(b.hp, b.hpMax),frac(b.lag, b.hpMax),b.phase === 2); dmg(Math.round(b.dmg)); broken(b.stance === 'broken'); opening(b.stance === 'broken' && s.prompt?.action === 'light'); phase2(b.phase === 2); }
    const dv = s.prompt || s.message || s.skip.visible ? s.device + s.padStyle : '';
    promptE(play && (!s.hud.combat || s.prompt?.action === 'light') && s.prompt && !open ? s.prompt.action + dv + s.prompt.text : ''); msgE(play && s.message ? s.message.key + dv + s.message.text : '');
    itemE(play && s.item && !open ? s.item.id + s.item.taken + s.item.name : '');
    itemOn(play && !!s.item && !open); skipOn(s.skip.visible && !open); if (s.skip.visible) { skipG(s.skip.action + dv); skipP(r3(clamp01(s.skip.progress))); }
    named(s.touch.named); waiting(s.touch.waiting); won(s.touch.won); locked(s.touch.locked);
    touchOn(s.touch.visible && s.screen !== 'title' && !open && !(s.banner && s.banner.kind !== 'area')); promptOn(!!s.prompt && s.prompt.action === 'interact');
    // over the fade
    fadeE(r3(clamp01(s.fade))); titleOn(s.screen === 'title' && !open); loadOn(s.screen === 'loading');
    if (s.screen === 'title') { press(s.device); rec([s.record.bestTime != null ? `Vigil ended in ${clock(s.record.bestTime)}` : '', s.record.deaths > 0 ? `Fallen ${s.record.deaths}` : ''].filter(Boolean).join('  ·  ')); }
    if (s.screen === 'loading') { prog(frac(s.loading.progress, 1)); loadLine(s.loading.line); drawCloth(s.time, lc, lf, .5); }
    drawBanner(); endE(s.ending.text ? s.ending.key + s.ending.text : ''); drawMenu();
  };
  draw(); const off = onUi(draw);
  return () => { off(); dot.dispose(); R.remove(); };
}
