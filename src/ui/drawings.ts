// Weapons, flask and input glyphs, all drawn here. Weapons in centimetres, grip at the origin, tip toward -y.
import type { ActionId, Device, UiState, WeaponClassId } from '../game/uiState.ts';

const SWORD = `<path class="b" d="M-2.7-10-2.5-31-2.1-33-2.4-35-1.9-83Q-1.5-91 0-96 1.5-91 1.9-83L2.2-58 1.8-56.5 2.3-55 2.7-10Z"/><path class="h" d="M0-94Q1.300-90 1.700-83L2.300-12H0Z"/>
<path class="b" d="M-10.6-11.6Q-5-9.6 0-10 5-9.6 10.6-11.6L10.2-8.2Q5-7.2 1.7-6.8L1.4 8-1.4 8-1.7-6.8Q-5-7.2-10.2-8.2Z"/><path class="b" d="M-1.5 8Q-3.4 9-3.3 11.4T0 14.3 3.3 11.4 1.5 8Z"/>
<path class="l" d="M-.5-13V-62L0-66 .5-62V-13M-1.5-4 1.5-5M-1.5-1 1.5-2M-1.5 2 1.5 1M-1.5 5 1.5 4M-1.2 11.2H1.2M-1.6-70-1.1-88M1.3-76 .9-89"/>`;
const SHIELD = `<path class="b" d="M-25-33Q-12-35.5 0-38 12-35.5 25-33L24.6-20 23.4-19 24.8-17Q25 6 14 21 7 30 0 35-7 30-14 21-25 6-25-12Z"/><path class="h" d="M0-34.200Q10-32 21.600-29.600L21.400-13Q21 5 11.600 18.600 6 26 0 30.400Z"/>
<path class="l" d="M-21.6-29.6Q-10-32 0-34.2 10-32 21.6-29.6L21.4-13Q21 5 11.6 18.6 6 26 0 30.4-6 26-11.6 18.6-21 5-21.6-13ZM0-34V-14M0 8V30M-21-6-9-4M21-6 9-4M0-14Q9-13 9-3 9 7 0 8-9 7-9-3-9-13 0-14M-5-20V-28M-2-20V-28M1.5-28 3.7-20 6-28M-8-21.5 9-27M-7-26 8-22M12 11 16-1M-14 6-10 16M6-31 10-24"/>`;
const GREAT = `<path class="b" d="M-3.4-15V-40L-6.6-44.6-5-46-4.5-88-3.9-90-4.6-92.5-4.9-138Q-4.4-149.5 0-152 4.4-149.5 4.9-138L4.7-118 4.2-116 4.8-113 5-46 6.6-44.6 3.4-40V-15Z"/><path class="h" d="M0-150Q3.800-148 4.400-138L4.400-46 2.800-40V-18H0Z"/>
<path class="b" d="M-19-17.4-17.8-13.4Q-6-12.4-2.2-12L-1.9 28H1.9L2.2-12Q6-12.4 17.8-13.4L19-17.4Q8-16 0-16T-19-17.4Z"/><path class="b" d="M-2.2 28-3.9 31.6-2.6 36.4H2.6L3.9 31.6 2.2 28Z"/>
<path class="l" d="M-1.5-46V-104L0-110 1.5-104V-46M-3.4-40H3.4M0-19V-38M-2-6 2-8M-2-1 2-3M-2 4 2 2M-1.9 9H1.9M-1.9 11H1.9M-2 17 2 15M-2 22 2 20M-3.2 32H3.2M-3.8-124-3.6-138Q-3-146 0-148.6M3.4-128 3.6-138"/>`;
const curve = (len: number, broken: boolean) => `<g transform="scale(${len})"><path class="b" d="${broken ? 'M-1.9-7Q-4.6-28-1.4-44 .6-53 4.6-60.5L6.4-58.8 7.4-60.8 8.6-59.6Q5.8-46 5-36L4.2-34.6 4.7-32Q3.4-20 2.5-7Z' : 'M-1.9-7Q-4.6-28-1.4-44 2-59 12-73 8.6-52 6.2-41L5.2-39.5 5.5-36Q3.6-22 2.5-7Z'}"/><path class="h" d="${broken ? 'M.4-9Q-1.600-28 1-42 2.400-51 6-58.500L7-59.500Q5-46 4.300-36L4-32Q2.800-20 2-8Z' : 'M.4-9Q-1.600-28 1-42 3.500-56 10.600-69.500 7.600-52 5.400-41L4.600-36Q3-22 2-8Z'}"/>
<path class="b" d="M-5.4-8.200Q0-9 5.600-7L5.200-5.200Q2.600-5.800 1.200-5.800L1.200 3Q1.500 7.500 4.600 9.300L3.200 11Q-1 9.600-1.300 4L-1.300-6Q-3-6.400-5.400-6.200Z"/><path class="l" d="M.4-9Q-1.6-28 1-42 2-48 4.4-54M-1.300-3 1.200-4M-1.300 0 1.200-1M-1.300 3 1.300 2M-.8 6 1.800 5"/></g>`;

const view = (x: number, y: number, w: number, h: number, body: string, cls = 'wpn') => `<svg class="${cls}" viewBox="${x} ${y} ${w} ${h}" style="aspect-ratio:${w}/${h}">${body}</svg>`;
/** large plate for the item panel */
export const PLATE: Record<WeaponClassId, string> = {
  sns: view(-13, -98, 78, 116, `<g transform="translate(37 -18)">${SHIELD}</g>${SWORD}`),
  gs: view(-32, -155, 64, 194, GREAT),
  tb: view(-13, -76, 58, 91, `${curve(1, false)}<g transform="translate(30 0)">${curve(1, true)}</g>`),
};
/** small silhouettes for the HUD */
export const SILHOUETTE: Record<WeaponClassId, string> = {
  sns: view(-13, -98, 74, 114, `<g transform="translate(35 -20)">${SHIELD}</g>${SWORD}`, 'sil'),
  gs: view(-21, -154, 42, 192, GREAT, 'sil'),
  tb: view(-8, -75, 44, 89, `${curve(1, false)}<g transform="translate(22 0)">${curve(1, true)}</g>`, 'sil'),
};

const FLASK_BODY = 'M-3.2-19.5-3-9.5Q-3.4-7.4-7.4-3.4-11.5 1-11.3 7-10.8 17.2 0 17.6 10.8 17.2 11.3 7 11.5 1 7.4-3.4 3.4-7.4 3-9.5L3.2-19.5Z';
let fid = 0;
export const flask = () => { const id = 'fk' + fid++; return `<svg class="flask" viewBox="-14 -28 28 48"><clipPath id="${id}"><path d="${FLASK_BODY}"/></clipPath><path d="${FLASK_BODY}" fill="#0b0b0b" fill-opacity=".62"/>
<g clip-path="url(#${id})"><rect class="fill" x="-12" y="-7" width="24" height="25"/></g><path class="o" d="${FLASK_BODY}"/><path class="o f" d="M-4.2-19.5H4.2V-22L2.8-22.8 3-26-2.8-26.4-2.6-22.8-4.2-22Z"/><path class="o" d="M-3.4-13.5Q0-12.3 3.4-13.5M-3.3-11.5Q0-10.3 3.3-11.5M3-12.5Q8-11 7.6-5.5"/></svg>`; };

// ── Input glyphs. 24 units high.
const g = (w: number, body: string, cls = '') => `<svg class="gl ${cls}" viewBox="0 0 ${w} 24" style="aspect-ratio:${w}/24">${body}</svg>`;
const txt = (x: number, y: number, s: string, size = 14) => `<text x="${x}" y="${y}" font-size="${size}">${s}</text>`;
export const key = (s: string) => { const w = s.length === 1 ? 22 : 13 + s.length * 7.6; return g(w, `<path d="M3.5 1.5H${w - 3.5}L${w - 1.5} 3.5V20.5L${w - 3.5} 22.5H3.5L1.5 20.5V3.5Z"/><path class="t" d="M4.5 19.2H${w - 4.5}"/>${txt(w / 2, s.length === 1 ? 15.6 : 14.8, s, s.length === 1 ? 15.5 : 12.5)}`); };
export const mouse = (b: 'L' | 'R' | 'M' | 'move') => g(18, `<path d="M9 1.5Q16.3 1.5 16.3 9.5V14Q16.3 22.5 9 22.5T1.7 14V9.5Q1.7 1.5 9 1.5Z"/><path class="t" d="M1.7 10.5H16.3M9 1.5V10.5"/>${b === 'L' ? '<path class="f" d="M7.8 2.8Q3 3.4 2.9 9.4H7.8Z"/>' : b === 'R' ? '<path class="f" d="M10.2 2.8Q15 3.4 15.1 9.4H10.2Z"/>' : b === 'M' ? '<path class="f" d="M7.4 4H10.6V9H7.4Z"/>' : ''}`);
const PSH: Record<string, string> = { A: 'M7.5 7.5 16.5 16.5M16.5 7.5 7.5 16.5', B: 'M12 6.6A5.4 5.4 0 1 1 11.99 6.6Z', X: 'M7.4 7.4H16.6V16.6H7.4Z', Y: 'M12 6.2 17.6 15.6H6.4Z' };
export const padBtn = (b: string, ps: boolean) => {
  if ('ABXY'.includes(b)) return g(24, `<circle cx="12" cy="12" r="10.6"/>${ps ? `<path class="s" d="${PSH[b]}"/>` : txt(12, 16.8, b, 15)}`);
  if (b === 'L' || b === 'R') return g(24, `<circle cx="12" cy="12" r="10.6"/><circle class="t" cx="12" cy="12" r="6.8"/>${txt(12, 15.9, b, 11)}`);
  if (b === 'R3') return g(24, `<circle cx="12" cy="12" r="10.6"/><circle class="t" cx="12" cy="12" r="7.6"/>${txt(12, 15.6, 'R', 10.5)}<path class="f" d="M12 23.8 9.6 20.2H14.4Z"/>`);
  if (b === 'MENU') return g(24, `<path d="M3.5 5.5H20.5V18.5H3.5Z"/><path class="t" d="M7 9H17M7 12H17M7 15H17"/>`);
  const l = ps ? { RB: 'R1', LB: 'L1', RT: 'R2', LT: 'L2' }[b]! : b, trig = b[1] === 'T', left = b[0] === 'L';
  const d = trig ? 'M4 22.5V9Q5 1.5 13 1.5H20L26 6V22.5Z' : 'M2 18.5V11Q4 5.5 11 5.5H28V18.5Z';
  return g(30, `<path ${left ? '' : 'transform="matrix(-1 0 0 1 30 0)"'} d="${d}"/>${txt(15, trig ? 17.4 : 16.6, l, 13)}`);
};

/** engraved signs on the touch rings, 48 x 48 */
export const TOUCH: Record<Exclude<ActionId, 'any'>, string> = {
  light: '<path class="f" d="M8 34.5Q25 33 38.5 10.5 32 32.5 8 34.5Z"/><path d="M10 26.5Q20 23.5 26.5 15.5"/>',
  heavy: '<path class="f" d="M24 39.5 18.6 33.5 20.2 9.5Q24 6.8 27.8 9.5L29.4 33.5Z"/><path d="M9.5 39.5 15.5 37.2M38.5 39.5 32.5 37.2M12 31.5 16 32.6M36 31.5 32 32.6"/>',
  dodge: '<circle class="f" cx="34" cy="11" r="4"/><path class="f" d="M14 27 27 14 32 17 28 24 36 22 42 17 37 25 27 28 24 24 21 27 30 31 24 42 25 34 16 32 6 39 2 39Z"/><path d="M25 15 17 15 10 22M12 27H5M19 10H9"/>',
  block: '<path d="M11 11.5 24 8.5 37 11.5V22Q36 33.5 24 40.5 12 33.5 11 22Z"/><path class="t" d="M24 8.5V40.5M11 21H37"/>',
  parry: '<path class="f" d="M9 38.5 34 8.5 37 10.8 11.5 40.5Z"/><path d="M39 38.5 28.6 26.2M20.2 16.4 12.5 7.5M30 34.5 36.5 28"/>',
  flask: '',
  lock: '<path d="M24 6V15M24 33V42M6 24H15M33 24H42"/><path class="f" d="M24 20 28 24 24 28 20 24Z"/><circle class="t" cx="24" cy="24" r="12.4"/>',
  interact: '<path d="M14 27.5V17.5M19.5 24V10.5M25 23.5V8.5M30.5 24.5V11.5M14 27.5Q15.5 40 25 40 34.5 40 36.5 24.5L38.8 18.5M14 27.5 9.8 22.5"/>',
  menu: '<path d="M18 12V36M20 12V36M28 12V36M30 12V36"/>',
};
export const ring = (a: Exclude<ActionId, 'any'>) => `<svg class="ring" viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="23"/><circle class="t" cx="24" cy="24" r="20.6"/></svg><svg class="sign" viewBox="0 0 48 48">${TOUCH[a]}</svg>`;

const KEYS: Record<ActionId, () => string> = { light: () => mouse('L'), heavy: () => key('C'), dodge: () => key('Space'), block: () => mouse('R'), parry: () => key('V'), flask: () => key('R'), lock: () => key('Q'), interact: () => key('E'), menu: () => key('Esc'), any: () => '' };
const PADS: Record<ActionId, string> = { light: 'RB', heavy: 'RT', dodge: 'B', block: 'LB', parry: 'LT', flask: 'X', lock: 'R3', interact: 'A', menu: 'MENU', any: '' };
export function glyph(a: ActionId, d: Device, ps: UiState['padStyle']): string {
  if (a === 'any') return '';
  if (d === 'pad') return padBtn(PADS[a], ps === 'ps');
  if (d === 'touch') return `<span class="gl tg">${a === 'flask' ? `<svg class="ring" viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="23"/></svg>${flask()}` : ring(a)}</span>`;
  return KEYS[a]();
}

/** controller outline with leaders, 520 x 300. Labels are real text so they follow the type size of the page. */
export function padSheet(ps: boolean): string {
  const face = (x: number, y: number, b: string) => `<circle cx="${x}" cy="${y}" r="11"/>${ps ? `<path class="s" transform="translate(${x - 10.2} ${y - 10.2}) scale(.85)" d="${PSH[b]}"/>` : txt(x, y + 4.6, b, 14)}`;
  const n = (x: string, p: string) => ps ? p : x;
  const lab = (x: number, y: number, anchor: string, name: string, what: string) => `<text class="lb" x="${x}" y="${y}" text-anchor="${anchor}" font-size="15"><tspan class="dimt">${name}</tspan>${name ? '  ' : ''}${what}</text>`;
  return `<svg class="sheet" viewBox="40 0 560 300">
<path d="M206 82Q222 74 244 78L250 84H310L316 78Q338 74 354 82 382 92 394 142 408 196 402 226 397 244 382 240 368 236 350 204 342 190 326 190H234Q218 190 210 204 192 236 178 240 163 244 158 226 152 196 166 142 178 92 206 82Z"/>
<path class="t" d="M190 84Q196 66 212 64L240 66 244 74M370 84Q364 66 348 64L320 66 316 74M200 60Q202 46 214 44L230 48 232 60M360 60Q358 46 346 44L330 48 328 60"/>
<circle cx="208" cy="122" r="19"/><circle class="t" cx="208" cy="122" r="12"/><circle cx="312" cy="160" r="19"/><circle class="t" cx="312" cy="160" r="12"/>
<path class="t" d="M242 146H252V155H261V165H252V174H242V165H233V155H242Z"/><path class="t" d="M262 108H272V115H262ZM288 108H298V115H288Z"/>
${face(352, 144, 'A')}${face(374, 122, 'B')}${face(330, 122, 'X')}${face(352, 100, 'Y')}
<path class="ld" d="M214 48 160 26H132M196 72 156 66H132M189 122H132M208 141 196 262H132M346 48 400 26H428M364 72 404 66H428M385 122H428M363 146 396 164H428M330 133 338 208 404 214H428M312 179V262H428M293 108 293 20"/>
${lab(126, 25, 'end', n('LT', 'L2'), 'Parry')}${lab(126, 43, 'end', '', 'Shield only')}${lab(126, 71, 'end', n('LB', 'L1'), 'Block')}${lab(126, 127, 'end', '', 'Move')}${lab(434, 31, 'start', n('RT', 'R2'), 'Heavy, hold to charge')}${lab(434, 71, 'start', n('RB', 'R1'), 'Strike')}
${lab(434, 127, 'start', '', 'Dodge, hold to run')}${lab(434, 169, 'start', '', 'Interact')}${lab(434, 219, 'start', '', 'Drink')}${lab(434, 267, 'start', '', 'Camera, press to lock on')}${lab(293, 14, 'middle', '', 'Menu')}</svg>`.replace('M208 141 196 262H132', '');
}
