import { field } from '../core/screen.ts';
import { canHold, hold, holds, letGo } from '../core/hold.ts';
// Keyboard + mouse, gamepad and touch → one Mapper plus a move vector and a look delta.
// TOUCH ELEMENTS (drawn by src/ui): [data-act="light|heavy|dodge|block|parry|flask|lock|interact|menu"], #touch-stick (see the end of uiState.ts).
import { Mapper, type Btn } from './sim/mapper.ts';
import type { Device } from './uiState.ts';
const KEYS: Record<string, Btn> = { Space: 'dodge', KeyC: 'heavy', KeyV: 'parry', KeyF: 'parry', KeyQ: 'lock', KeyR: 'flask', KeyE: 'interact', Escape: 'menu', KeyP: 'menu' };
const PAD: Record<number, Btn> = { 0: 'interact', 1: 'dodge', 2: 'flask', 4: 'block', 5: 'light', 6: 'parry', 7: 'heavy', 9: 'menu', 11: 'lock' };
const MOVE: Record<string, [number, number]> = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
export type Nav = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';
const PAD_NAV: Record<number, Nav> = { 0: 'ok', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
function stickScale(x: number, y: number, dead: number, power: number) {
  const size = Math.hypot(x, y);
  return size < dead ? 0 : Math.min(1, (size - dead) / (0.95 - dead)) ** power / size;
}
/** How fast the look answers. The slider bends the whole scale, so its middle, where every player starts, is calm, and its end is as fast as it ever was. */
const pace = (sensitivity: number) => 0.36 ** (1 - sensitivity);
export class Input {
  map = new Mapper(); device: Device = 'kbm'; padStyle: 'xbox' | 'ps' = 'xbox';
  /** stick, x right, y forward, length ≤ 1 */ mx = 0; my = 0;
  /** radians since last read */ lookX = 0; lookY = 0;
  private owedX = 0; private owedY = 0; private turnX = 0; private turnY = 0;
  any = false; nav: Nav[] = []; locked = false; wantLock = false; /** play in full screen */ full = true; onUnlock: (() => void) | null = null; sensitivity = 0.5; invertY = false; menuOpen = false;
  private keys = new Set<string>(); private canvas: HTMLElement; private padPrev: boolean[] = []; private padAxis = 0; private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null; private drag: { id: number; x: number; y: number } | null = null; private acts = new Map<number, { el: HTMLElement; b: Btn }>(); private mouseBtn: (Btn | null)[] = [null, null, null]; private repeat = 0;
  constructor(canvas: HTMLElement) { this.canvas = canvas; const on = (t: EventTarget, n: string, f: (e: any) => void, o?: AddEventListenerOptions) => t.addEventListener(n, f, o);
    on(window, 'keydown', (e: KeyboardEvent) => { if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || (this.locked && !e.metaKey && !e.ctrlKey && !e.code.startsWith('F'))) e.preventDefault(); if (e.repeat) return; this.use('kbm'); this.any = true; this.keys.add(e.code); if (e.code === 'ShiftLeft') this.map.run = true;
      const n = ({ ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'ok', KeyE: 'ok', Space: 'ok', Escape: 'back' } as Record<string, Nav>)[e.code]; if (n) this.nav.push(n);
      const b = KEYS[e.code]; if (b && !(this.menuOpen && b !== 'menu')) this.map.down(b); });
    on(window, 'keyup', (e: KeyboardEvent) => { this.keys.delete(e.code); if (e.code === 'ShiftLeft') this.map.run = false; const b = KEYS[e.code]; if (b && !(b === 'parry' && (this.keys.has('KeyV') || this.keys.has('KeyF')))) this.map.up(b); });
    on(window, 'blur', () => this.clear());
    on(document, 'visibilitychange', () => { if (document.hidden) this.clear(); });
    let turn = field.turn;
    field.onResize(() => { if (turn !== field.turn) { turn = field.turn; this.clear(); } });
    on(window, 'contextmenu', e => e.preventDefault());
    on(window, 'mousedown', (e: MouseEvent) => { if (this.device === 'touch' && !e.isTrusted) return; if (this.device === 'pad') this.use('kbm'); this.any = true; if (this.menuOpen) return; if (this.lost) { void this.take(); if (e.button === 0) return; }
      const b: Btn | null = e.button === 0 ? (e.shiftKey ? 'heavy' : 'light') : e.button === 2 ? 'block' : e.button === 1 ? 'lock' : null; if (!b) return; e.preventDefault(); this.mouseBtn[e.button] = b; this.map.down(b); });
    on(window, 'mouseup', (e: MouseEvent) => { const b = this.mouseBtn[e.button]; if (b) this.map.up(b); this.mouseBtn[e.button] = null; });
    on(window, 'mousemove', (e: MouseEvent) => { if (!this.locked) return; const mx = field.dx(e.movementX, e.movementY), my = field.dy(e.movementX, e.movementY); if (Math.abs(mx) > 400 || Math.abs(my) > 400) return; if (mx || my) this.use('kbm'); const k = (0.0009 + this.sensitivity * 0.0028) * pace(this.sensitivity); this.owedX += mx * k; this.owedY += my * k * (this.invertY ? -1 : 1); });
    // leaving the full screen gives the mouse back as well: both mean pause
    on(document, 'fullscreenchange', () => { if (!document.fullscreenElement && this.locked) this.release(); });
    const held = () => { const was = this.locked; this.locked = holds(canvas); if (was && !this.locked && this.wantLock) this.onUnlock?.(); };
    on(document, 'pointerlockchange', held); held();
    // touch
    on(document, 'pointerdown', (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      this.use('touch');
      const target = e.target as Element;
      // A touch must not also become a compatibility mouse attack. Panels
      // consume their own presses, even when their action closes the panel.
      e.preventDefault();
      if (this.menuOpen || target.closest('.title-settings,.trail-note.at-fire,.graves.on')) return;
      this.any = true;
      const el = target.closest<HTMLElement>('[data-act]');
      if (el) {
        const b = el.dataset.act as Btn;
        this.acts.set(e.pointerId, { el, b }); el.classList.add('down'); this.map.down(b);
        return;
      }
      const x = field.x(e), y = field.y(e);
      if (x < field.width * 0.4 && !this.stick) {
        this.stick = { id: e.pointerId, x, y, dx: 0, dy: 0 }; this.knob();
      } else if (!this.drag) this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }, { capture: true });
    on(document, 'pointermove', (e: PointerEvent) => {
      const s = this.stick, d = this.drag;
      if (s?.id === e.pointerId) {
        const px = field.x(e), py = field.y(e);
        let x = px - s.x, y = py - s.y;
        const l = Math.hypot(x, y);
        // The base follows the thumb, so turning back answers at once.
        if (l > 56) { x *= 56 / l; y *= 56 / l; s.x = px - x; s.y = py - y; }
        s.dx = x; s.dy = y; this.knob();
      } else if (d?.id === e.pointerId) {
        // Rotate deltas, so a toolbar resize never moves the camera.
        const k = (0.0035 + this.sensitivity * 0.006) * pace(this.sensitivity), x = e.clientX - d.x, y = e.clientY - d.y;
        this.owedX += field.dx(x, y) * k;
        this.owedY += field.dy(x, y) * k * 0.8 * (this.invertY ? -1 : 1);
        d.x = e.clientX; d.y = e.clientY;
      }
    }, { capture: true });
    const up = (e: PointerEvent) => {
      const a = this.acts.get(e.pointerId);
      if (a) {
        this.acts.delete(e.pointerId);
        for (const other of this.acts.values()) if (other.b === a.b) return;
        a.el.classList.remove('down'); this.map.up(a.b);
      }
      if (this.stick?.id === e.pointerId) { this.stick = null; this.knob(); }
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    on(document, 'pointerup', up, { capture: true }); on(document, 'pointercancel', up, { capture: true });
    if (matchMedia?.('(pointer: coarse)').matches) this.device = 'touch';
  }
  // Cutscenes consume transient taps. At handoff only the buttons still
  // physically held get a fresh action. Guard is sampled continuously.
  resumeCombat() {
    for (const button of ['light','heavy','parry','flask','dodge'] as const) {
      if (this.map.held[button]) {
        this.map.up(button);
        this.map.down(button);
      }
    }
  }
  clear() {
    for (const { el } of this.acts.values()) el.classList.remove('down');
    this.acts.clear(); this.mouseBtn.fill(null); this.keys.clear(); this.map.clear();
    this.stick = this.drag = null; this.knob();
    this.mx = this.my = this.lookX = this.lookY = this.owedX = this.owedY = this.turnX = this.turnY = 0; this.any = false; this.nav.length = 0;
  }
  private use(d: Device) { this.device = d; }
  private knob() { const el = document.getElementById('touch-stick'), s = this.stick; if (!el) return; el.classList.toggle('on', !!s); if (s) { const st = el.style; st.setProperty('--sx', s.x + 'px'); st.setProperty('--sy', s.y + 'px'); st.setProperty('--kx', s.dx + 'px'); st.setProperty('--ky', s.dy + 'px'); } else for (const v of ['--sx', '--sy', '--kx', '--ky']) el.style.removeProperty(v); }
  /** the player turns the camera with a mouse we do not have */
  get lost() { return this.wantLock && !this.locked && this.device === 'kbm' && canHold(); }
  /** Takes mouse and screen; false when the browser refuses. Gamepad and touch need neither. */
  take(): Promise<boolean> { return this.device !== 'kbm' || !canHold() ? Promise.resolve(true) : hold(this.canvas, this.full); }
  release() { if (this.locked) letGo(); }
  // Headsets, docks, mice and remote desktops also call themselves gamepads, often with an axis or a button stuck at one end: the player would run
  // backwards for ever. So a device counts from the moment a person uses it: a button that was up goes down, or (known pads) a stick leaves its middle.
  // An axis counts once it has been seen at rest in the middle.
  private pads = new Map<string, { rest: boolean[]; down: boolean[]; awake: boolean }>(); private padKey = '';
  private pad() {
    let list: (Gamepad | null)[] = []; try { list = [...navigator.getGamepads?.() ?? []]; } catch { /* not allowed here */ }
    let gp: Gamepad | null = null, stick = [0, 0, 0, 0], before: boolean[] = [], key = this.padKey;
    for (const g of list) {
      if (!g?.connected || g.axes.length < 4 && g.mapping !== 'standard') continue;
      const known = g.mapping === 'standard', id = g.index + g.id, on = g.buttons.map(b => b.pressed || b.value > .35);
      let m = this.pads.get(id); if (!m) this.pads.set(id, m = { rest: [], down: known ? [] : on, awake: false });
      const a = [0, 1, 2, 3].map(i => { const v = g.axes[i] ?? 0; if (Math.abs(v) < .25) m.rest[i] = true; return m.rest[i] ? v : 0; });
      const press = on.some((v, i) => v && !m.down[i]), push = a.some(v => Math.abs(v) > .5);
      if (press || known && push) m.awake = true;
      if (m.awake && (press || push || this.padKey === id && !gp)) { gp = g; stick = a; before = m.down; key = id; }
      m.down = on;
    }
    if (!gp) return null;
    if (key !== this.padKey) { this.padKey = key; this.padPrev = [...before]; }
    return { id: gp.id, buttons: gp.buttons, stick };
  }
  /** once per rendered frame, before the steps */
  poll(dt: number) {
    // mouse and thumb: every bit of the way arrives, spread over about three frames, so a turn starts and ends softly
    const part = 1 - Math.exp(-dt * 40), dx = this.owedX * part, dy = this.owedY * part; this.owedX -= dx; this.owedY -= dy; this.lookX += dx; this.lookY += dy;
    let x = 0, y = 0; for (const k of this.keys) { const m = MOVE[k]; if (m) { x += m[0]; y += m[1]; } } const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    if (this.stick) { const s = this.stick, r = Math.hypot(s.dx, s.dy) / 56, q = r < 0.12 ? 0 : Math.min(1, 0.25 + (r - 0.12) / 0.45); if (q > 0) { x = s.dx / (r * 56) * q; y = -s.dy / (r * 56) * q; } else x = y = 0; }
    const gp = this.pad();
    if (gp) {
      let used = false;
      for (let i = 0; i < gp.buttons.length; i++) {
        const b = gp.buttons[i], on = b.pressed || b.value > 0.35, was = this.padPrev[i];
        this.padPrev[i] = on;
        if (on === !!was) continue;
        if (i === 10 && on) this.map.run = true;
        const a = PAD[i];
        if (on) {
          used = this.any = true;
          const n = PAD_NAV[i];
          if (n) this.nav.push(n);
          if (a && !(this.menuOpen && a !== 'menu')) this.map.down(a);
        } else if (a) this.map.up(a);
      }
      const axes = gp.stick, left = stickScale(axes[0], axes[1], 0.16, 1.15), right = stickScale(axes[2], axes[3], 0.14, 1.7);
      const px = axes[0] * left, py = axes[1] * left, rx = axes[2] * right, ry = axes[3] * right;
      if (px || py) { x = px; y = -py; used = true; } else if (this.device === 'pad') this.map.run = false; if (rx || ry) used = true;
      // the stick sets a speed: it is taken up gently, held evenly and let go quickly
      const k = (1.6 + this.sensitivity * 3.4) * pace(this.sensitivity), gx = rx * k * 1.15, gy = ry * k * 0.75 * (this.invertY ? -1 : 1);
      this.turnX += (gx - this.turnX) * (1 - Math.exp(-dt * (Math.abs(gx) > Math.abs(this.turnX) ? 8 : 22))); this.turnY += (gy - this.turnY) * (1 - Math.exp(-dt * (Math.abs(gy) > Math.abs(this.turnY) ? 8 : 22)));
      this.lookX += this.turnX * dt; this.lookY += this.turnY * dt;
      const ny = Math.abs(axes[1]) > 0.6 ? Math.sign(axes[1]) : 0, nx = Math.abs(axes[0]) > 0.6 ? Math.sign(axes[0]) * 2 : 0, na = ny || nx; this.repeat -= dt; if (na && (na !== this.padAxis || this.repeat <= 0)) { this.repeat = na === this.padAxis ? 0.14 : 0.4; this.nav.push(na === -1 ? 'up' : na === 1 ? 'down' : na < 0 ? 'left' : 'right'); } this.padAxis = na;
      if (used) { this.use('pad'); this.padStyle = /sony|054c|dualsense|dualshock|playstation/i.test(gp.id) ? 'ps' : 'xbox'; } }
    else if (this.padPrev.some(Boolean)) { this.padPrev.length = 0; this.map.clear(); }
    this.mx = x; this.my = y; }
  rumble(strong: number, weak: number, ms: number) { if (this.device !== 'pad') return; try { for (const g of navigator.getGamepads()) (g as any)?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch {} }
}
