// Raw buttons → intents, once per simulation step. No DOM. Everything acts on the way DOWN: the dodge leaves with the press, and a button still held after it runs on into a sprint.
import { TUNING } from '../../core/moves.ts';
import type { Act } from './player.ts';
export type Btn = 'light' | 'heavy' | 'dodge' | 'block' | 'parry' | 'flask' | 'lock' | 'interact' | 'menu';
export const BTNS: Btn[] = ['light', 'heavy', 'dodge', 'block', 'parry', 'flask', 'lock', 'interact', 'menu'];
export class Mapper {
  held: Record<Btn, boolean> = Object.fromEntries(BTNS.map(b => [b, false])) as Record<Btn, boolean>;
  /** presses since the last step (so that a press shorter than a step is never lost) */ edge: Record<Btn, number> = Object.fromEntries(BTNS.map(b => [b, 0])) as Record<Btn, number>;
  queue: Act[] = []; /** a second way to sprint, without a dodge first (Shift, left stick click) */ run = false; private runT = 0; dodgeT = 0; sprint = false; private dodging = false;
  down(b: Btn) { if (!this.held[b]) { this.held[b] = true; this.edge[b]++; if (b === 'light' || b === 'heavy' || b === 'parry' || b === 'flask') this.queue.push(b); } }
  up(b: Btn) { this.held[b] = false; }
  clear() { for (const b of BTNS) { this.held[b] = false; this.edge[b] = 0; } this.queue.length = 0; this.dodging = this.sprint = this.run = false; this.runT = 0; }
  /** one step. `moving`: the stick is deflected (hold = sprint only then) */
  step(moving: boolean): Act | null {
    if (this.edge.dodge) { this.dodging = true; this.dodgeT = 0; this.edge.dodge = 0; this.queue.push('dodge'); }
    if (this.dodging) { this.dodgeT += 1 / 60;
      if (!this.held.dodge) { this.dodging = false; this.sprint = false; }
      else if (this.dodgeT >= TUNING.player.holdSprint) this.sprint = moving; }
    this.runT = this.run ? this.runT + 1 / 60 : 0; if (this.runT > 0.15 && moving) this.sprint = true; else if (!this.dodging) this.sprint = false;
    const a = this.queue.length ? this.queue[this.queue.length - 1] : null; this.queue.length = 0; return a; }
  take(b: Btn) { const n = this.edge[b]; this.edge[b] = 0; return n > 0; }
}
