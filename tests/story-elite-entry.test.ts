import test from 'node:test';
import assert from 'node:assert/strict';
import { StoryCombat, LAB_EPISODE, BRAWLER_EPISODE, DEMON_LUBU_EPISODE } from '../src/story/episode.ts';
import { applyDamage } from '../src/battle/combat/damage.ts';

for (const episode of [LAB_EPISODE, BRAWLER_EPISODE, DEMON_LUBU_EPISODE]) {
  test(`${episode.id}: two elites enter with three escorts using the ordinary enemy entrance`, () => {
    const combat = new StoryCombat([], () => .4, false, episode, []);
    combat.carts.ally.cannon = undefined;
    combat.commanders!.ally.nextWaveAt = Infinity;
    for (let i = 0; i < 15000 && combat.stage === 'soldiers'; i++) {
      combat.step();
      if (combat.stage === 'soldiers') for (const u of combat.soldiers) if (u.team === 'enemy') u.hp = 0;
    }
    assert.equal(combat.stage, 'elites');
    // Chapter three can still have survivors from the last wave when this group arrives.
    const group = combat.soldiers.filter(u => u.team === 'enemy' && u.hp > 0).slice(-5);
    assert.equal(group.length, 5);
    assert.equal(group.filter(u => u.elite).length, 2);
    assert.equal(group.filter(u => !u.elite).length, 3);
    assert.equal(combat.objectiveCount, combat.totalEnemies + 5 + (episode.id === 'lost-laboratory' ? 2 : 1));
    for (const unit of group) {
      assert.equal(unit.hp, unit.maxHp);
      assert.ok(unit.y < 0 && unit.entry, 'spawn beyond the top edge with an entry path');
      assert.equal(!!unit.entry.airdrop, episode.id === 'demon-lubu');
      if (unit.entry.airdrop) {
        const hp = unit.hp;
        applyDamage([{ target: unit, team: 'ally', kind: 'arrow', amount: 20 }], [], [], [], combat.elapsed, () => .5);
        assert.equal(unit.hp, hp, 'airdrop units cannot take damage before landing');
      }
    }
  });
}
