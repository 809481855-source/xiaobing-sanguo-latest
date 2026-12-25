import assert from 'node:assert/strict';
import test from 'node:test';
import { STANDARD_HERO_NAMES, TEAMS } from '../src/battle/catalog.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { attackStyle, isHeroAttackStyle } from '../src/battle/combat/attack-style.ts';
import { COMMANDERS } from '../src/battle/combat/formation.ts';
import { HERO_TROOPS } from '../src/battle/combat/heroes.ts';
import { COMMANDER_SKILL_PRESETS, HERO_SKILL_PRESETS } from '../src/battle/combat/skill-presets.ts';

test('each recruitable hero has its own active and two distinct support presets', () => {
  assert.deepEqual(Object.keys(HERO_SKILL_PRESETS).sort(), Object.keys(STANDARD_HERO_NAMES).sort());
  const ids = new Set<string>();
  for (const { active, supports } of Object.values(HERO_SKILL_PRESETS)) {
    assert.match(active.id, /^hero\./);
    assert.equal(supports.length, 2);
    assert.ok(supports.some(support => support.effect === 'damage-up'));
    assert.ok(supports.some(support => ['damage-reduction', 'shield'].includes(support.effect)));
    for (const skill of [active, ...supports]) {
      assert.ok(skill.name && skill.intent);
      assert.ok(!ids.has(skill.id), `duplicate preset ID: ${skill.id}`);
      ids.add(skill.id);
    }
  }
  assert.equal(ids.size, Object.keys(STANDARD_HERO_NAMES).length * 3);
});

test('each hero active preset binds a distinct skill style', () => {
  const expected = {
    'hero-liu-bei': 'twin', 'hero-cao-cao': 'iron', 'hero-guan-yu': 'jade', 'hero-zhang-fei': 'thunder',
    'hero-lu-bu': 'halberd', 'hero-zhuge-liang': 'wind', 'hero-sima-yi': 'shadow',
    'hero-diao-chan': 'petal', 'hero-zhou-yu': 'flame',
  } as const;
  for (const hero of Object.keys(expected) as HeroSprite[]) {
    const style = attackStyle(HERO_TROOPS[hero], hero);
    assert.equal(style, expected[hero]);
    assert.ok(isHeroAttackStyle(style));
    assert.equal(HERO_SKILL_PRESETS[hero].active.delivery, hero === 'hero-zhang-fei' ? 'channel' : 'barrage');
  }
  assert.equal(attackStyle('archer'), 'archer');
});

test('both lords use the same three active skills and the production reinforcement interval', () => {
  for (const team of TEAMS) {
    const preset = COMMANDER_SKILL_PRESETS[team];
    assert.deepEqual(preset.actives.map(skill => skill.effect), ['heal', 'recruit', 'cannon']);
    assert.deepEqual(preset.actives.map(skill => skill.name), ['回血', '发号施令', '开炮']);
    assert.equal(COMMANDERS[team].waveInterval, 5);
    assert.equal(COMMANDERS[team].skill, undefined);
  }
});
