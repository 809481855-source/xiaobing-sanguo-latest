import assert from 'node:assert/strict';
import test from 'node:test';
import { airborneProjectile } from '../src/battle/airborne-presentation.ts';
import type { Art } from '../src/battle/art.ts';
import { AIRBORNE_VISUAL, airborneLift } from '../src/battle/combat/airborne.ts';
import { STRIKE_TIME, TROOP_FALL_TIME } from '../src/battle/combat/config.ts';
import { applyDamage, hitY } from '../src/battle/combat/damage.ts';
import type { CombatSetup, Impact, Projectile } from '../src/battle/combat/model.ts';
import type { FieldState } from '../src/battle/combat/presentation.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { collectAttacks } from '../src/battle/combat/weapons.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { NEW_RECRUITS } from '../src/battle/new-recruits.ts';
import { TROOP_RENDER_SCALE } from '../src/battle/troop-attack-atlas.ts';
import { RUNTIME_RESOURCES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const setup: CombatSetup = { soldiers: [], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined } } };
const fakeImage = (id: string) => ({ id }) as unknown as CanvasImageSource;

test('lantern stays visibly above its own ground shadow while moving, aiming, firing and fading', () => {
  const roster = new BattleRoster(setup, () => .5);
  const lantern = roster.spawnRecruit({ team: 'ally', troop: 'archer', x: 360, y: 790 }, 0);
  const ground = roster.spawnRecruit({ team: 'ally', troop: 'guard', x: 360, y: 800 }, 0);
  const art: Art = { newRecruits: { troop2: fakeImage('lantern'), troop1: fakeImage('ground') } };
  const view = { width: 720, height: 1600, dpr: 1 };
  const paint = (time: number, phase: FieldState['phase'] = 'running', effectTime = time) => {
    const events: string[] = [];
    const shadows: { x: number; y: number; w: number; h: number }[] = [];
    let drawY = NaN, column = NaN;
    const context = {
      fillStyle: '',
      ellipse(x: number, y: number, w: number, h: number) {
        if (this.fillStyle === '#392b23') { shadows.push({ x, y, w, h }); events.push('shadow'); }
      },
      drawImage(image: { id: string }, ...rect: number[]) {
        events.push(image.id);
        if (image.id === 'lantern') { drawY = rect[5]; column = rect[0] / NEW_RECRUITS.troop2.cell[0]; }
      },
      createLinearGradient: () => ({ addColorStop() {} }),
    };
    const ctx = new Proxy(context, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    const state: FieldState = { elapsed: time, debrisTime: effectTime, phase, compactEffects: true,
      combat: { soldiers: roster.soldiers, carts: roster.carts, elapsed: time, deploying: false, deploymentTime: 0,
        projectiles: [], impacts: [], shellMisses: [], swings: [], deaths: [] } };
    drawField(ctx, art, state, battleLayout(view), view);
    const foot = drawY + NEW_RECRUITS.troop2.foot[1] * TROOP_RENDER_SCALE;
    assert.ok(Math.abs(foot - (lantern.y - airborneLift(lantern, time))) < 1e-8);
    assert.equal(shadows.length, 2);
    const [airShadow, groundShadow] = shadows;
    assert.deepEqual(airShadow, { x: lantern.x + 6, y: lantern.y + 2, w: 24, h: 7 });
    assert.deepEqual(groundShadow, { x: ground.x, y: ground.y + 2, w: airShadow.w, h: airShadow.h });
    assert.ok(airShadow.y - foot >= AIRBORNE_VISUAL.height - AIRBORNE_VISUAL.bob);
    assert.deepEqual(events, ['shadow', 'shadow', 'ground', 'lantern'], 'air body composites above the ground rank');
    assert.equal(ground.y, 800);
    return { foot, column };
  };
  Object.assign(lantern, { mode: 'chasing', walkDistance: 48 });
  const moving = paint(1);
  assert.equal(moving.column, 0);
  assert.equal(paint(1.35).column, 0);
  assert.notEqual(paint(1.35).foot, moving.foot);
  assert.deepEqual(paint(1, 'paused'), moving);
  Object.assign(lantern, { mode: 'windup', swingAt: 2.04 });
  assert.equal(paint(2).column, 1);
  Object.assign(lantern, { mode: 'idle', swingAt: undefined, strikeUntil: 2.1 + STRIKE_TIME });
  assert.equal(paint(2.1).column, 2);
  Object.assign(lantern, { hp: 0, fallAt: 2.2, mode: 'fallen' });
  assert.equal(paint(2.2, 'running', 2.2 + TROOP_FALL_TIME * .8).column, 0);
  assert.ok(RUNTIME_RESOURCES.every(item => !item.path.endsWith('troop2-walk-south.png')));
});

test('airborne shot and impact projection do not change the simulated hit plane or damage', () => {
  const roster = new BattleRoster(setup, () => .5);
  const lantern = roster.spawnRecruit({ team: 'ally', troop: 'archer', x: 360, y: 800 }, 0);
  const ground = roster.spawnRecruit({ team: 'enemy', troop: 'guard', x: 440, y: 730 }, 0);
  Object.assign(lantern, { swingAt: 1, aimX: .75, aimY: -.66 });
  const shots: Projectile[] = [];
  collectAttacks(roster, [{ unit: lantern, target: ground }], shots, [], [], 1);
  const [shot] = shots;
  assert.equal(shot.kind, 'arrow');
  assert.equal(shot.y, lantern.y - 21 + lantern.aimY * 11);
  assert.equal(airborneProjectile(shot, ground).y, shot.y - airborneLift(lantern, 1));
  const arrival = { ...shot, x: ground.x, y: hitY(ground), traveled: 170 };
  assert.equal(airborneProjectile(arrival, ground).y, hitY(ground));
  assert.equal(shot.damage, lantern.stats.damage);
  const hits: Impact[] = [];
  const oldHp = lantern.hp;
  applyDamage([{ target: lantern, kind: 'arrow', team: 'enemy', amount: 5 }], hits, [], [], 1, () => .5);
  assert.equal(lantern.hp, oldHp - 5);
  assert.equal(hits[0].y, hitY(lantern));
  assert.equal(hits[0].visualLift, airborneLift(lantern, 1));
});

test('lantern-to-lantern projectiles draw from the flying attacker to the flying target', () => {
  const roster = new BattleRoster(setup, () => .5);
  const attacker = roster.spawnRecruit({ team: 'ally', troop: 'archer', x: 360, y: 800 }, 0);
  const target = roster.spawnRecruit({ team: 'enemy', troop: 'archer', x: 360, y: 700 }, 0);
  assert.equal(attacker.recruitKind, 'troop2'); assert.equal(target.recruitKind, 'troop2');
  Object.assign(attacker, { swingAt: 1, aimX: 0, aimY: -1 });
  const shots: Projectile[] = [];
  collectAttacks(roster, [{ unit: attacker, target }], shots, [], [], 1);
  assert.equal(shots.length, 1);
  const shot = shots[0];
  assert.ok(shot.airView);
  assert.equal(shot.airView!.from, airborneLift(attacker, 1));
  assert.equal(shot.airView!.to, airborneLift(target, 1));
  assert.equal(airborneProjectile(shot, target).y, shot.y - airborneLift(attacker, 1));
  const arriving = { ...shot, x: target.x, y: hitY(target), traveled: shot.airView!.distance };
  assert.equal(airborneProjectile(arriving, target).y, hitY(target) - airborneLift(target, 1));
});
