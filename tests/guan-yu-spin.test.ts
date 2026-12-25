import assert from 'node:assert/strict';
import test from 'node:test';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { createBattleFormation } from '../src/battle/combat/formation.ts';
import { ARENA } from '../src/battle/combat/config.ts';
import { applyDamage } from '../src/battle/combat/damage.ts';
import { GUAN_SPIN, makeGuanSpin, updateGuanSpin } from '../src/battle/combat/guan-yu-ultimate.ts';

const formation = createBattleFormation(() => .5);
test('Guan Yu himself roams and deals repeated contacts for six seconds, then returns without damaging', () => {
  const board = new BattleRoster({ soldiers: [
    { id:'guan', hero:'hero-guan-yu', troop:'guard', x:360, y:965, team:'ally' },
    { id:'enemy', troop:'guard', x:360, y:850, team:'enemy', maxHp:10000 },
    { id:'friend', troop:'guard', x:360, y:850, team:'ally', maxHp:10000 },
  ], carts:{ ally:{ ...formation.carts.ally, cannon:undefined } } }, () => .5);
  const hero=board.teams.ally[0], enemy=board.teams.enemy[0], spin=makeGuanSpin(hero, 1);
  const initial={x:hero.x,y:hero.y}; let count=0, furthest=0;
  assert.equal(updateGuanSpin(board,hero,spin,.5,ARENA).damage.length,0);
  for(let tick=61;tick<=420;tick++) {
    const result=updateGuanSpin(board,hero,spin,tick/60,ARENA);
    for(const hit of result.damage) { assert.equal(hit.target,enemy); assert.equal(hit.amount,GUAN_SPIN.damage); count++; }
    furthest=Math.max(furthest,Math.hypot(hero.x-initial.x,hero.y-initial.y));
    assert.ok(result.active);
  }
  assert.ok(furthest>30, 'hero position changes'); assert.ok(count>=2,'repeated contacts');
  let completed=false;
  for(let tick=421;tick<600;tick++) {
    const result=updateGuanSpin(board,hero,spin,tick/60,ARENA);
    assert.equal(result.damage.length,0,'no damage after six-second attack');
    if(!result.active) { completed=true;break; }
  }
  assert.ok(completed); assert.deepEqual({x:hero.x,y:hero.y},initial);
});


test('Guan ultimate damages heroes and both story bosses without knockup while ordinary soldiers are knocked up', () => {
  const board = new BattleRoster({ soldiers: [
    { id:'guan', hero:'hero-guan-yu', troop:'guard', x:360, y:800, team:'ally' },
    { id:'soldier', troop:'guard', x:380, y:800, team:'enemy', maxHp:10000 },
    { id:'hero', hero:'hero-cao-cao', troop:'guard', x:380, y:800, team:'enemy', maxHp:10000 },
    { id:'boss1', storyBossForm:1, troop:'guard', x:380, y:800, team:'enemy', maxHp:10000 },
    { id:'boss2', storyBossForm:2, troop:'guard', x:380, y:800, team:'enemy', maxHp:10000 },
  ], carts:{ ally:{ ...formation.carts.ally, cannon:undefined } } }, () => .5);
  const hero=board.teams.ally[0], spin=makeGuanSpin(hero,1);
  const {damage}=updateGuanSpin(board,hero,spin,1.1,ARENA);
  assert.deepEqual(new Set(damage.map(hit=>hit.target.id)),new Set(['soldier','hero','boss1','boss2']));
  for (const hit of damage) {
    assert.equal(hit.amount,GUAN_SPIN.damage);
    assert.equal(!!hit.knockup,hit.target.id==='soldier');
    assert.equal(!!hit.knockback,hit.target.id==='soldier');
  }
  const impacts=[]; applyDamage(damage,impacts,[],[],1.1,()=>.5);
  for (const unit of board.teams.enemy) {
    assert.equal(unit.hp,10000-GUAN_SPIN.damage);
    assert.equal(!!unit.knockback,unit.id==='soldier');
    assert.equal(!!impacts.find(hit=>hit.targetId===unit.id)?.tornado,unit.id==='soldier');
  }
});
