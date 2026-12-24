import { field } from '../core/screen.ts';
import './choice.css';
import { choice } from '../game/choosing.ts';
import { ARMS, STATS } from '../game/text.ts';
import { CLASSES } from '../core/moves.ts';
import { flushUi, type UiState } from '../game/uiState.ts';
import { glyph, key } from './drawings.ts';

const arrow = '<svg viewBox="0 0 36 22"><path d="M34 11H5M14 2 3 11l11 9"/><path d="M16 7 6 11l10 4-2-4Z"/></svg>';
const mark = '<svg viewBox="0 0 160 14" aria-hidden="true"><path d="M0 8 33 6l15 1 59-1 16 1 8-2 4 1 25 1-25 2-4 1-8-2-49 1-31-1Z"/></svg>';
const labels = ['stagger','speed','reach','guard'] as const;

export function bindGraves(root: HTMLElement, state: UiState) {
  const panel = document.createElement('div'), note = document.createElement('div');
  root.append(note, panel); note.className = 'trail-note'; panel.className = 'graves';
  panel.innerHTML = `<div class="graves-head">Choose a weapon<small></small></div>
    <div class="graves-row">${ARMS.map((a,i) => `<button data-slot="${i}"><span>${a.kind}</span></button>`).join('')}</div>
    <p class="past"></p><section><div class="turn-page"><button data-cmd="left" aria-label="Previous weapon">${arrow}</button><span></span><button data-cmd="right" aria-label="Next weapon">${arrow}</button></div>
    <div aria-live="polite" class="engraving"></div>
    <div class="take-row"><button data-cmd="ok"></button><button data-cmd="back"></button></div></section>`;
  const slots = panel.querySelectorAll('button[data-slot]');
  const pane = panel.querySelector('.engraving')!;
  let id = -1, x = 0, y = 0, slot = -1;
  panel.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!choice.open || id !== -1 || e.button !== 0) return;
    const button = (e.target as Element).closest('button');
    const cmd = button?.dataset.cmd;
    if (cmd === 'left' || cmd === 'right' || cmd === 'ok' || cmd === 'back') { choice.send(cmd); flushUi(); return; }
    slot = Number(button?.dataset.slot ?? -1);
    x = field.x(e); y = field.y(e); id = e.pointerId; if (e.isTrusted) panel.setPointerCapture(id);
  });
  panel.addEventListener('pointerup', e => {
    if (e.pointerId !== id) return;
    id = -1;
    if (!choice.open) return;
    const dx = field.x(e) - x, dy = field.y(e) - y;
    if (Math.abs(dx) > Math.max(28, Math.abs(dy))) choice.send(dx < 0 ? 'right' : 'left');
    else if (slot >= 0 && Math.hypot(dx,dy) < 22) choice.send(choice.pick(x / field.width, y / field.height, slot));
  });
  panel.addEventListener('pointercancel', e => { if (id === e.pointerId) id = -1; });
  panel.addEventListener('lostpointercapture', e => { if (id === e.pointerId) id = -1; });
  note.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (choice.resting && e.button === 0) { choice.send('ok'); flushUi(); }
  });
  // Keep the inscription and stat callbacks out of the per-frame check.
  function showArm(index: number, d: UiState['device'], ps: UiState['padStyle']) {
    panel.querySelector('.graves-head small')!.textContent = d === 'touch' ? 'Tap or swipe · Return here to switch' : d === 'pad' ? 'Move left or right · Return here to switch' : 'Click to inspect · Return here to switch';
    const a = ARMS[index], w = CLASSES[a.id], stats = STATS[a.id];
    const equipped = state.weapon ? STATS[state.weapon] : null;
    panel.querySelector('.past')!.textContent = a.past;
    slots.forEach((b,i) => b.setAttribute('aria-pressed', String(index === i)));
    panel.querySelector('.turn-page span')!.innerHTML = d === 'kbm' ? key('A') + `　${index + 1} of 3　` + key('D') : `${index + 1} of 3`;
    pane.innerHTML = `<h2>${w.name}</h2><p class="tactic">${a.fight}</p>
      <div class="measures">${labels.map(k => {
        const now = stats[k], from = equipped?.[k] ?? now;
        const bars = [1,2,3,4,5].map(v => `<b class="${v <= now ? v > from ? 'lit gain' : 'lit' : v <= from ? 'loss' : ''}"></b>`);
        return `<div><span>${k}</span><i aria-label="${now} of 5">${bars.join('')}</i></div>`;
      }).join('')}</div>`;
    panel.querySelector('[data-cmd=ok]')!.innerHTML = (d === 'touch' ? '' : glyph('interact',d,ps)) + (state.weapon === a.id ? 'Keep equipped' : state.weapon ? 'Exchange' : 'Take weapon') + mark;
    panel.querySelector('[data-cmd=back]')!.innerHTML = (d === 'touch' ? '' : d === 'pad' ? glyph('dodge',d,ps) : key('Esc')) + 'Leave';
  }
  let old = -1, device = '', pad = '', hint = '', quiet = false, far = false, unarmed = false, parry = true;
  return () => {
    const empty = state.screen === 'play' && !state.weapon && !state.hud.combat;
    if (empty !== unarmed) root.classList.toggle('unarmed', unarmed = empty);
    if ((state.weapon === 'sns') !== parry) root.classList.toggle('no-parry', !(parry = state.weapon === 'sns'));
    if (choice.far !== far) root.classList.toggle('far', far = choice.far);
    if (choice.quiet !== quiet) root.classList.toggle('quiet', quiet = choice.quiet);
    const show = choice.open && state.menu.page === 'none';
    const index = show ? choice.index : -1;
    const next = state.menu.page !== 'none' || show ? '' : choice.resting ? 'rest' : choice.hint;
    const d = state.device, ps = state.padStyle;
    if (index === old && next === hint && device === d && pad === ps) return;
    hint = next; device = d; pad = ps; old = index;
    root.classList.toggle('trial', next === 'practice');
    note.classList.toggle('on', !!next); note.classList.toggle('practice', !!next && !!state.weapon && next !== 'rest'); note.classList.toggle('at-fire', next === 'rest');
    if (next === 'practice') note.innerHTML = d === 'touch' ? 'Tap Strike to try your weapon' : `${glyph('light',d,ps)} Try a strike`;
    else if (next === 'technique') {
      const hold = state.weapon !== 'tb';
      const action = state.weapon === 'sns' ? 'block' : hold ? 'heavy' : 'light';
      const button = d !== 'touch' ? glyph(action,d,ps) : action === 'light' ? 'Strike' : action === 'block' ? 'Block' : 'Heavy';
      const result = state.weapon === 'sns' ? 'to raise the shield' : hold ? 'to charge a swing' : 'again to chain cuts';
      note.innerHTML = `${hold ? 'Hold' : d === 'touch' ? 'Tap' : 'Press'} ${button} ${result}`;
    } else if (next) note.textContent = next === 'rest' ? (d === 'touch' ? 'Change weapon' : 'Left or right to change weapon') : next;
    panel.classList.toggle('on', show);
    if (!show) { id = -1; return; }
    showArm(index, d, ps);
  };
}
