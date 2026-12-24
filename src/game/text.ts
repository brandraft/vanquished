import {CLASSES, PLAYER_ATTACKS} from '../core/moves.ts';
import {WEAPONS} from '../rig/skeleton.ts';

// Every line of text in the game. Foot soldiers wrote most of it: short, plain, about their hands and the weather. Nobody explains.
// 'king' is said of him who left (loading) and once more, at the very end, of whoever is standing there.
export const TEXT = {
  area: 'Mornfeld',
  bossName: 'Orsolt, Captain of the XVII Legion',
  fallen: 'SLÆGEN', // Old English: slain
  vigil: 'VANQUISHED',
  loading: ['The king said he would be back before dark.', 'It is not dark yet.', 'Nobody told them to stop.', 'One of them is still standing.'],
  prompts: {
    message: 'Read', take: 'Choose a weapon', swap: 'Change weapon', kindle: 'Light the watchfire', rest: 'Rest', gate: 'Enter',
    banner: 'Take up the standard', rise: 'Stand', riposte: 'Riposte',
  },
  /** which of the dead speaks at the fire after a death: killing move -> message */
  answers: { sweepR: 2, sweepL: 2, slam: 3, cleave: 3, cleaveLate: 3, thrust: 2, thrust2: 2, slashR: 4, slashL: 4, pierce: 4, spin: 2, butt: 1, stomp: 1 } as Record<string, number>,
  emptyHands: 'Choose a weapon first. The three graves are behind you.',
  // order = LAYOUT.messages
  messages: [
    'Watch the man, not the flag.',
    'Rest between blows. Keep enough strength to get clear.',
    'Do not run from his spear. Roll in, under it.',
    'He lifts it, then he waits. Do not roll too soon.',
    'Turn his blow with your shield. Drink while his spear is stuck.',
  ],
  drink: 'Drink while his spear is stuck in the mud.',
  // what each message teaches, shown with the current device's glyphs under the line
  lessons: ['lock', 'stamina', 'dodge', 'dodge', 'parry'] as const,
  ending: ['He held until the king came.'],
  sheathed: 'Choose a weapon first.',
  resume: 'Resume', controls: 'Controls', settings: 'Settings', quit: 'Leave for the title', back: 'Back',
  quality: 'Quality', master: 'Volume', music: 'Music', sfx: 'Sounds', sensitivity: 'Camera speed', invertY: 'Invert camera Y', fullScreen: 'Full screen',
  paused: 'Paused', stay: 'Stay', leaveFight: 'Leave the fight?', leaveField: 'Leave the field?',
};
// Compare a single standing strike across all three arms. Each row is
// relative to its strongest weapon. More lit marks always mean an advantage.
type Arm = keyof typeof CLASSES;
function measures(id: Arm) {
  const hit = PLAYER_ATTACKS[id].light1.hits![0], weapon = CLASSES[id];
  return { stagger: hit.poise, speed: 1 / hit.t0, reach: WEAPONS[weapon.right].tip, guard: weapon.guard };
}
const raw = { sns: measures('sns'), gs: measures('gs'), tb: measures('tb') };
function rating(id: Arm) {
  const result: Record<keyof typeof raw.sns, number> = { ...raw[id] };
  for (const key of Object.keys(result) as (keyof typeof result)[]) {
    result[key] = Math.round(5 * result[key] / Math.max(raw.sns[key],raw.gs[key],raw.tb[key]));
  }
  return result;
}
export const STATS = { sns: rating('sns'), gs: rating('gs'), tb: rating('tb') };

export const ARMS = [
  { id: 'sns', kind: 'Sword & shield', past: 'The sword and shield of a common soldier.', fight: 'Block safely or parry to break his guard.' },
  { id: 'gs', kind: 'Greatsword', past: 'A heavy sword for slow, strong hands.', fight: 'Slow swings stagger him but leave you exposed.' },
  { id: 'tb', kind: 'Twin blades', past: 'Two light blades, made as a pair.', fight: 'Strike in quick bursts and dodge away.' },
] as const;
