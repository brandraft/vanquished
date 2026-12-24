import type { ClipBook } from '../../clip.ts';
import { crisp } from './util.ts';
import { forsake, forsakeShort } from './forsake.ts';
import { P1 } from './p1.ts';
import { P2 } from './p2.ts';
import { COMMON } from './common.ts';
import { KNEEL } from './kneel.ts';
import { trajectories, returns } from './trajectories.ts';
export const BOSS_CLIPS: ClipBook = crisp({ ...COMMON, forsake, forsakeShort, ...KNEEL, ...P1, ...P2 });

for (const key in BOSS_CLIPS) {
  const entry = BOSS_CLIPS[key];
  if (typeof entry === 'function') {
    BOSS_CLIPS[key] = stance => ({ ...entry(stance), solved: trajectories[stance + '.' + key] });
  } else {
    entry.solved = trajectories[key.includes('.') ? key : entry.stance + '.' + key];
  }
}

for (const [key, next, path] of returns) {
  const entry = BOSS_CLIPS[key];
  if (typeof entry !== 'function') (entry.links ??= {})[next] = path;
}
