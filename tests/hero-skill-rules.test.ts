import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { hitY } from '../src/battle/combat/damage.ts';
import { drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { HERO_SKILLS, heroOrbit } from '../src/battle/combat/hero-skill-rules.ts';
import type { HeroAttackStyle } from '../src/battle/combat/attack-style.ts';
import { resolveHeroWave } from '../src/battle/combat/hero-projectile.ts';
import type { CombatBoard, Damage, HeroSkillCue, Projectile, Soldier, SoldierSpawn } from '../src/battle/combat/model.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};
function sim(...units: SoldierSpawn[]) {
  const battle = new CombatSimulation({ carts, soldiers: units }, () => .5);
  for (const unit of battle.soldiers) freeze(unit);
  return battle;
}
function freeze(unit: Soldier) {
  unit.readyAt = Infinity;
  unit.stats = { ...unit.stats, moveSpeed: 0 };
}
const enemy = (id: string, x: number, y: number): SoldierSpawn => ({ id, x, y, troop: 'guard', team: 'enemy', maxHp: 500 });
function fire(battle: CombatSimulation, style: HeroAttackStyle, chosen: Soldier, x = 40, y = hitY(chosen), distance = 590, team: 'ally' | 'enemy' = 'ally') {
  const shot: Projectile = { x, y, kind: 'wave', targetId: chosen.id, style, team, damage: 20,
    speed: 530 / COMBAT_STEP, dirX: 1, dirY: 0, traveled: 0, launchedAt: battle.elapsed,
    heroWave: { style, limit: distance, origin: { x, y }, variant: 'main', hits: new Set(), canHitCart: false,
      ...(style === 'wind' && { grazed: new Set<string>() }) } };
  battle.projectiles.push(shot);
  return shot;
}

for (const side of ['ally', 'enemy'] as const) test(`${side}: a crescent stops on its second distinct target`, () => {
  const other = side === 'ally' ? 'enemy' : 'ally';
  const battle = sim(...[enemy('first',175,804),enemy('focus',313,800),enemy('edge',410,846),enemy('outside',410,895)].map(unit => ({ ...unit, team: other })),
    { ...enemy('friend',255,800), team: side });
  const [first,focus,edge,outside,friend] = battle.soldiers;
  fire(battle,'jade',focus,40,hitY(focus),640,side);
  battle.step(); battle.step();
  assert.equal(first.hp,490);
  assert.equal(focus.hp,480);
  assert.equal(edge.hp,500);
  assert.equal(outside.hp,500);
  assert.equal(friend.hp,500);
  assert.deepEqual(battle.impacts.map(hit=>hit.targetId),[first.id,focus.id]);
});

test('purple lightning hits any body on the full length and cannot reach a unit past its endpoint', () => {
  const battle = sim(enemy('front',154,800),enemy('end',459,800),enemy('beyond',610,800),enemy('off',312,861));
  const [front,end,beyond,off] = battle.soldiers;
  fire(battle,'thunder',end,40,hitY(end),419);
  battle.step();
  assert.ok(front.hp < 500 && end.hp < 500);
  assert.equal(beyond.hp,500); assert.equal(off.hp,500);
  assert.equal(battle.projectiles.length,0);
  const cue = battle.heroSkillCues.find(cue=>cue.kind==='beam');
  assert.equal(cue?.length,419);
});

for (const style of ['wind','halberd'] as const) test(`${style}: one primary burst launches exactly three different secondary targets and cannot cascade`, () => {
  const battle = sim(enemy('primary',240,784),enemy('high',330,656),enemy('right',411,785),enemy('low',370,928));
  const [primary,...others] = battle.soldiers;
  fire(battle,style,primary);
  battle.step();
  const children = battle.projectiles.filter(shot=>shot.heroWave?.variant==='split');
  const cue = battle.heroSkillCues.find(cue=>cue.kind==='burst')!;
  assert.equal(children.length,3);
  assert.equal(cue.style,style);
  assert.equal(new Set(children.map(shot=>shot.targetId)).size,3);
  assert.ok(children.every(shot=>shot.targetId!==primary.id));
  assert.equal(primary.hp,480);
  if (style==='wind') {
    const d = cue.x - 40;
    children.forEach((child,i)=>assert.deepEqual({x:child.x,y:child.y},heroOrbit(cue,d,i)));
  }
  for(let i=0;i<40;i++) battle.step();
  const childDamage = Math.floor(20*HERO_SKILLS[style].split!);
  for(const unit of others) assert.equal(unit.hp,500-childDamage);
  assert.equal(primary.hp,480);
  assert.equal(battle.projectiles.length,0);
});

test('blue satellites that pass over an enemy before detaching deal exactly one smaller hit', () => {
  const battle = sim(enemy('primary',410,800),enemy('edge',202,869));
  const [primary,edge]=battle.soldiers;
  const shot=fire(battle,'wind',primary);
  shot.speed=780;
  let grazes=0;
  for(let i=0;i<45;i++) {
    battle.step();
    grazes+=battle.impacts.filter(hit=>hit.at===battle.elapsed&&hit.targetId===edge.id&&hit.skillMark==='graze').length;
  }
  assert.equal(grazes,1);
  assert.ok(edge.hp<500);
});

test('Diao Chan completes a one-second charge and the petal burst has one visible radius for every contact', () => {
  const battle=sim({ ...enemy('caster',75,800),team:'ally',hero:'hero-diao-chan' },enemy('primary',240,800),
    enemy('within',225,845),enemy('outside',335,967));
  const [hero,primary,within,outside]=battle.soldiers;
  hero.readyAt=0;
  battle.step(); const begin=battle.elapsed;
  while (battle.elapsed<begin+.975) battle.step();
  assert.equal(battle.projectiles.length,0);
  while(!battle.projectiles.length) battle.step();
  assert.ok(Math.abs(battle.elapsed-begin-1)<1e-8);
  hero.readyAt=Infinity;
  for(let i=0;i<24;i++) battle.step();
  assert.ok(primary.hp<500 && within.hp<500);
  assert.equal(outside.hp,500);
  const cue=battle.heroSkillCues.find(item=>item.kind==='burst');
  assert.equal(cue?.radius,HERO_SKILLS.petal.burst);
  assert.equal(battle.impacts.filter(hit=>hit.targetId===within.id).length,1);
});

for (const team of ['ally', 'enemy'] as const) test(`${team}: the crescent cannot hit from behind its weapon or strike an off-field entrant`, () => {
  const other = team === 'ally' ? 'enemy' : 'ally';
  const battle = sim(...[
    enemy('forward', 340, 440), enemy('rear', 218, 440), enemy('still-out', 400, 407),
    enemy('entered', 475, 410),
  ].map(unit => ({ ...unit, team: other })));
  const [forward, rear, out, entered] = battle.soldiers;
  const entry = { startY: -50, mergeY: 420, destination: { x: 500, y: 500 }, merged: false };
  out.entry = { ...entry }; entered.entry = { ...entry };
  const shot = fire(battle, 'jade', forward, 245, hitY(forward), 460, team);
  const hits: Damage[] = [];
  resolveHeroWave(boards(battle), shot, 420, 1, hits, [], []);
  assert.deepEqual(hits.map(hit => hit.target.id), [forward.id, entered.id]);
  assert.ok(!hits.some(hit => hit.target === rear || hit.target === out));
});

function boards(battle: CombatSimulation): CombatBoard {
  return { soldiers: battle.soldiers, carts: battle.carts,
    teams: { ally: battle.soldiers.filter(u => u.team === 'ally'), enemy: battle.soldiers.filter(u => u.team === 'enemy') },
    entities: new Map(battle.soldiers.map(u => [u.id, u])) };
}

for (const style of ['wind', 'halberd'] as const) test(`${style}: surviving splash or graze targets cannot be selected again or absorb a child`, () => {
  const battle = sim(enemy('first',240,800),enemy('already-hit',217,845),enemy('new',372,901),enemy('too-far',592,865));
  const [first, touched, fresh, far] = battle.soldiers;
  for (const unit of battle.soldiers) unit.radius = 12;
  const shot = fire(battle, style, first, 95, hitY(first));
  const board = boards(battle);
  const hits: Damage[] = [], children: Projectile[] = [];
  resolveHeroWave(board, shot, 220, 1, hits, [], children);
  assert.equal(hits.filter(hit => hit.target === touched).length, 1);
  assert.ok(hits.some(hit => hit.target === first));
  assert.deepEqual(children.map(child => child.targetId), [fresh.id]);
  const follow: Damage[] = [];
  for (const child of children) resolveHeroWave(board, child, 400, 1.1, follow, [], []);
  assert.deepEqual(follow.map(hit => hit.target.id), [fresh.id]);
  assert.ok(!hits.some(hit => hit.target === far));
});

test('point-blank explosions draw their whole atlas frame but still exclude rear targets from damage', () => {
  const battle = sim(enemy('first', 265, 800), enemy('rear', 213, 800), enemy('side', 271, 861));
  const [first, rear, side] = battle.soldiers;
  const shot = fire(battle, 'flame', first, 240, hitY(first));
  const hits: Damage[] = [], cues: HeroSkillCue[] = [];
  resolveHeroWave(boards(battle), shot, 200, 1, hits, cues, []);
  assert.ok(!hits.some(hit => hit.target === rear));
  assert.ok(hits.some(hit => hit.target === side));
  const burst = cues.find(cue => cue.kind === 'burst');
  assert.ok(burst);
  assert.ok(hits.some(hit => hit.target === first));
  assert.equal(burst.radius, HERO_SKILLS.flame.burst);
  const draws: number[][] = [];
  const ctx = new Proxy({
    clip() { assert.fail('contact art should not inherit the damage plane as a mask'); },
    drawImage(_image: CanvasImageSource, ...args: number[]) { draws.push(args); },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  drawHeroSkillCue(ctx, { flame: {} as CanvasImageSource }, burst, burst.at);
  assert.equal(draws.length, 1);
  const w = burst.radius * (2 / .76);
  assert.deepEqual(draws[0].slice(-4), [-w / 2, -w / 2, w, w]);
});

test('Cao Cao retains the original full core and Guan Yu only loses overshoot travel', () => {
  assert.equal(HERO_SKILLS.iron.across, 50);
  assert.deepEqual([HERO_SKILLS.iron.flightWidth, HERO_SKILLS.iron.flightHeight], [116, 112]);
  assert.equal(HERO_SKILLS.jade.across, 53);
  assert.equal(HERO_SKILLS.jade.carry, 85);
});

for (const style of ['twin', 'iron', 'jade'] as const) for (const side of ['ally', 'enemy'] as const)
  test(`${side} ${style}: first contact continues and final contact ends core while keeping the trail`, () => {
    const other = side === 'ally' ? 'enemy' : 'ally';
    const battle = sim(...[enemy('first', 220, 800), enemy('second', 440, 800), enemy('third', 620, 800)]
      .map(unit => ({ ...unit, team: other })));
    const [first, second, third] = battle.soldiers;
    const shot = fire(battle, style, second, 40, hitY(second), 680, side);
    shot.speed = 1200;
    let sawFirst = false, sawFinal = false;
    for (let i = 0; i < 50 && !sawFinal; i++) {
      battle.step();
      const fresh = battle.impacts.filter(hit => hit.at === battle.elapsed);
      if (fresh.some(hit => hit.targetId === first.id)) {
        sawFirst = true;
        assert.ok(battle.projectiles.includes(shot), 'the core continues past the first hit');
        assert.ok(!battle.heroSkillCues.some(cue => cue.kind === 'dissolve' && cue.at === battle.elapsed));
      }
      if (fresh.some(hit => hit.targetId === second.id)) {
        sawFinal = true;
        assert.ok(!battle.projectiles.includes(shot), 'the core stops at the last hit');
        assert.ok(battle.heroSkillCues.some(cue => cue.kind === 'dissolve' && !cue.core && cue.trail));
        assert.ok(!battle.heroSkillCues.some(cue => cue.kind === 'dissolve' && cue.core && cue.at === battle.elapsed));
      }
    }
    assert.ok(sawFirst && sawFinal);
    assert.equal(third.hp, 500);
  });

test('a three-target pierce setting stops at the third target, even in one simulation step', () => {
  const profile = HERO_SKILLS.jade as { maxTargets?: number };
  const previous = profile.maxTargets;
  try {
    profile.maxTargets = 3;
    const battle = sim(enemy('one', 175, 800), enemy('two', 285, 800), enemy('three', 395, 800), enemy('four', 505, 800));
    const shot = fire(battle, 'jade', battle.soldiers[1], 40, hitY(battle.soldiers[1]), 640);
    battle.step();
    assert.deepEqual(battle.impacts.map(hit => hit.targetId), ['one', 'two', 'three']);
    assert.ok(!battle.projectiles.includes(shot));
    assert.equal(battle.soldiers[3].hp, 500);
    assert.ok(battle.heroSkillCues.some(cue => cue.kind === 'dissolve' && !cue.core && cue.trail));
  } finally { profile.maxTargets = previous; }
});
