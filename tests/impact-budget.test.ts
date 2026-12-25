import assert from 'node:assert/strict';
import test from 'node:test';
import type { Impact, ShellMiss } from '../src/battle/combat/model.ts';
import { detailForImpacts } from '../src/battle/impact-detail.ts';
import { selectImpactDetail } from '../src/battle/render/impact-budget.ts';

const hit = (targetId: string, at: number, props: Partial<Impact> = {}): Impact => Object.freeze({
  x: 20, y: 30, at, kind: 'wave', target: 'soldier', team: 'ally', targetId, damage: 10, style: 'jade', ...props,
});
const miss = (at: number): ShellMiss => Object.freeze({ x: 30, y: 40, groundY: 60, at, kind: 'shell', team: 'ally', direction: { dirX: 1, dirY: 0 } });

test('render budget only selects original contacts within their phase windows, prioritizing cart and real shell impacts', () => {
  const cart = hit('cart', 1.5, { kind: 'shell', target: 'cart' });
  const ground = hit('troop', 1.9, { kind: 'shell' });
  const recentMiss = miss(1.95);
  const olderMiss = miss(1.85);
  const expired = hit('expired', 1.75);
  const future = hit('future', 2.01);
  const first = hit('repeat', 1.9, { skillMark: 'jade-big' });
  const second = hit('repeat', 1.95, { skillMark: 'jade-small' });
  const ordinary = hit('ordinary', 1.99, { style: 'guard', kind: 'melee' });
  const source = Object.freeze([cart, expired, first, ground, second, ordinary, future]);
  const result = selectImpactDetail(source, Object.freeze([olderMiss, recentMiss]), 2,
    { skillLifetime: .25, shellLifetime: .75, isSkillImpact: contact => contact.kind === 'wave' });
  assert.deepEqual([...result.skill], [second]);
  assert.deepEqual([...result.shell], [cart, ground, recentMiss]);
  assert.equal(source[2], first);
  assert.equal(source[4], second);
  assert.equal(first.skillMark, 'jade-big');
  assert.equal(second.skillMark, 'jade-small');
});

test('busy skill rendering stops classifying hits when the existing cap is filled', () => {
  const source = Object.freeze(Array.from({ length: 100 }, (_, i) => hit(`unit-${i}`, 1.9)));
  let classified = 0;
  const result = selectImpactDetail(source, [], 2, { skillLifetime: .25, shellLifetime: .75,
    isSkillImpact: () => { classified++; return true; },
  });
  assert.equal(classified, 5);
  assert.deepEqual([...result.skill], source.slice(-5).reverse());
  assert.deepEqual([...detailForImpacts(source, [], 2).skill], [...result.skill]);
});
