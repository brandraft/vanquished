// The only channel between game and interface. Plain data, no DOM, no logic.
//
// HOW THE INTERFACE USES IT
//   import { ui, onUi, uiActions } from '../game/uiState.ts';
//   onUi(() => { ...compare ui.* with what you last drew, touch the DOM only on change... });
// The game mutates `ui` and calls flushUi() exactly once per rendered frame. Never write to `ui` from the interface;
// call uiActions.* instead (the game installs the handlers, they are no-ops before that).
// Entry point expected by the game: `export function createUi(root: HTMLElement): void` in src/ui/index.ts.
// The interface must not take pointer events during play, except [data-act] touch controls and the menu.
import type { Quality } from '../core/types.ts';

export type WeaponClassId = 'sns' | 'gs' | 'tb';
export type Device = 'kbm' | 'pad' | 'touch';
/** Actions a prompt can refer to; the interface draws the glyph for ui.device / ui.padStyle. Same names as data-act on touch buttons. */
export type ActionId = 'light' | 'heavy' | 'dodge' | 'block' | 'parry' | 'flask' | 'lock' | 'interact' | 'menu' | 'any';

export type MenuItem =
  | { id: string; kind: 'action'; label: string }
  | { id: string; kind: 'slider'; label: string; value: number }                       // 0..1, steps of 0.05
  | { id: string; kind: 'choice'; label: string; value: number; options: string[] }    // value = index
  | { id: string; kind: 'toggle'; label: string; value: boolean };

export interface UiState {
  /** loading: progress screen. title: logotype + "press any button". play: HUD allowed. cutscene: no HUD (skip hint allowed).
   *  ending: nothing but fade and `ending` text. */
  screen: 'loading' | 'title' | 'play' | 'cutscene' | 'ending';
  loading: { progress: number; line: string };
  /** 0 = clear, 1 = black over the 3D picture and the HUD. Draw banners (fallen/vigil), title and loading above it. The game animates it. */
  fade: number;
  device: Device;
  padStyle: 'xbox' | 'ps';
  /** seconds since page start, for idle animation */
  time: number;

  hud: { visible: boolean; combat: boolean };          // visible = allowed at all; combat = false: may fade out when values are idle
  hp: number; hpLag: number; hpMax: number;            // lag is already delayed and animated by the game: just draw it
  stamina: number; staminaLag: number; staminaMax: number; // stamina may be negative (-20): draw 0
  flasks: number; flasksMax: number;
  weapon: WeaponClassId | null;
  /** increments when an action was refused for lack of stamina: a tiny shake/tint of the stamina bar */
  staminaDenied: number;

  boss: {
    visible: boolean; name: string; hp: number; lag: number; hpMax: number; phase: 1 | 2;
    /** accumulated recent damage shown at the right end of the bar; 0 = hide */
    dmg: number;
    stance: 'normal' | 'broken';                       // broken = critical possible
  };
  /** lock-on dot in CSS pixels */
  lock: { on: boolean; x: number; y: number };
  prompt: { action: ActionId; text: string } | null;
  /** large announcements. `t` = seconds since shown; `key` changes on each new banner. The game clears it (null). */
  banner: { kind: 'fallen' | 'vigil' | 'area'; text: string; t: number; dur: number; key: number } | null;
  /** ground message box, low centre */
  message: { text: string; key: number } | null;
  /** item panel while standing at a cairn */
  item: { id: WeaponClassId; name: string; blurb: string; stagger: number; speed: number; reach: number; guard: number; taken: boolean } | null; // stats 1..5
  /** hold-to-skip ring in cutscenes: progress 0..1 */
  skip: { visible: boolean; progress: number; action: ActionId };
  /** summary on the ending/title */
  record: { bestTime: number | null; deaths: number; lastWeapon: WeaponClassId | null; runTime: number };
  ending: { text: string | null; key: number };

  /** page 'none' = closed. The game owns selection and values, for keyboard, pad and pointer alike. 'controls' has only a Back item: draw the control sheets there. */
  menu: { page: 'none' | 'confirm' | 'pause' | 'settings' | 'controls'; title: string; index: number; items: MenuItem[]; /** waiting for the browser to hand over the mouse */ busy?: boolean };
  settings: Settings;
  touch: { visible: boolean; named: boolean; locked: boolean; waiting: boolean; won: boolean };
}
export interface Settings {
  quality: 'auto' | Quality; master: number; music: number; sfx: number; sensitivity: number; invertY: boolean; flipScreen: boolean; fullScreen: boolean;
}

export const ui: UiState = {
  screen: 'loading', loading: { progress: 0, line: '' }, fade: 1, device: 'kbm', padStyle: 'xbox', time: 0,
  hud: { visible: false, combat: false }, hp: 1000, hpLag: 1000, hpMax: 1000, stamina: 100, staminaLag: 100, staminaMax: 100,
  flasks: 5, flasksMax: 5, weapon: null, staminaDenied: 0,
  boss: { visible: false, name: '', hp: 1, lag: 1, hpMax: 1, phase: 1, dmg: 0, stance: 'normal' },
  lock: { on: false, x: 0, y: 0 }, prompt: null, banner: null, message: null, item: null,
  skip: { visible: false, progress: 0, action: 'interact' },
  record: { bestTime: null, deaths: 0, lastWeapon: null, runTime: 0 }, ending: { text: null, key: 0 },
  menu: { page: 'none', title: '', index: 0, items: [] },
  settings: { quality: 'auto', master: 0.9, music: 0.8, sfx: 0.9, sensitivity: 0.5, invertY: false, flipScreen: false, fullScreen: true },
  touch: { visible: false, named: true, locked: false, waiting: false, won: false },
};

/** Interface → game. Handlers are installed by the game. */
export const uiActions = {
  titleSettings: () => {},
  /** pointer moved over item i */ menuHover: (_i: number) => {},
  /** click / Enter on item i (choice: next option, toggle: flip) */ menuPick: (_i: number) => {},
  /** set a slider directly 0..1 (drag), or a choice index */ menuSet: (_i: number, _v: number) => {},
  /** close page / go back */ menuBack: () => {},
};

const subs: ((s: UiState) => void)[] = [];
export function onUi(fn: (s: UiState) => void): () => void { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; }
export function flushUi() { for (let i = 0; i < subs.length; i++) subs[i](ui); }

/* TOUCH CONTROLS (drawn by the interface, read by src/game/input.ts)
   Any element with [data-act] is a button: light heavy dodge block parry flask lock interact menu.
   input.ts listens for pointerdown/up/cancel on document in capture phase and uses closest('[data-act]'); it toggles the class "down".
   #touch-stick: the floating left stick. input.ts writes CSS variables on it: --sx --sy (base centre, px), --kx --ky (knob offset, px, max 56) and class "on" while held.
   Everything else on the right half of the screen drags the camera. The left 40% of the screen (outside buttons) spawns the stick. */
