import assert from 'node:assert/strict';
import test from 'node:test';
import type { Art } from '../src/battle/art.ts';
import { drawAttackCharge } from '../src/battle/attack-fx.ts';
import { COMBAT_STEP } from '../src/battle/combat/config.ts';
import { HERO_SKILL_PRESETS } from '../src/battle/combat/skill-presets.ts';
import { HERO_SKILLS } from '../src/battle/combat/hero-skill-rules.ts';
import type { HeroCast, Projectile } from '../src/battle/combat/model.ts';
import { drawField } from '../src/battle/field.ts';
import { drawHeroSkillCue } from '../src/battle/hero-skill-fx.ts';
import { heroCastSocket, heroWavePose } from '../src/battle/hero-cast-fx.ts';
import { heroReleaseDirection, heroVisualCastSocket } from '../src/battle/combat/hero-skill-origin.ts';
import { heroSkillEnhanced as atlas } from '../src/battle/hero-skill-sequence.ts';
import { GENERAL_SCALE, heroAttackAtlases, HERO_ATLAS_SCALE, HERO_ATTACK_CELL, heroAtlasRenderScale } from '../src/battle/hero-attack-atlas.ts';
import type { HeroSprite } from '../src/battle/catalog.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const hero = 'hero-cao-cao';
const marker = {} as CanvasImageSource;
const skill = {} as CanvasImageSource;
const art: Art = { heroSkills: { enhanced: skill, iron: {} as CanvasImageSource }, heroAttacks: { [hero]: { image: marker, directions: heroAttackAtlases[hero]!.directions } } };
const view = { width: 720, height: 1600, dpr: 1 };
const layout = battleLayout(view);
const carts = {
  ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
  enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined },
};

function scene(team: 'ally' | 'enemy', dx: number, dy: number, caster: HeroSprite = hero) {
  const state = new BattleState({ carts, soldiers: [
    { id: 'caster', team, x: 350, y: 800, troop: 'archer', hero: caster },
    { id: 'target', team: team === 'ally' ? 'enemy' : 'ally', x: 350 + dx, y: 800 + dy, troop: 'guard', hero: 'hero-guan-yu', maxHp: 500 },
  ] });
  state.action('start');
  state.combat.soldiers[1].readyAt = 100;
  return state;
}

test('both teams cast from the hand in the released pose and trade clipping for full effects above the caster', () => {
  for (const team of ['ally', 'enemy'] as const) for (const [dx, dy, face, behind] of [
    [0, -130, 0, true], [110, -110, 1, true], [125, 0, 2, false], [0, 130, 4, false], [-125, 0, 6, false],
  ] as const) {
    const state = scene(team, dx, dy);
    for (let i = 0; i < 45 && !state.combat.projectiles.length; i++) state.advance(COMBAT_STEP);
    const [wave] = state.combat.projectiles;
    assert.ok(wave?.heroCast);
    assert.equal(wave.traveled, 0);
    const socket = heroVisualCastSocket(wave.heroCast);
    const pose = heroWavePose(wave)!;
    assert.equal(socket.behind, behind);
    assert.deepEqual([pose.x, pose.y, pose.dirX, pose.dirY], [socket.x, socket.y, wave.dirX, wave.dirY]);
    assert.ok(socket.y < wave.heroCast.y);
    const draws: string[] = [];
    const ctx = new Proxy({
      drawImage: (image: CanvasImageSource, sx: number, sy: number) => {
        if (image === skill) draws.push(sy === atlas.styles.iron.phases.flight.row * atlas.cell ? 'wave' : 'muzzle');
        if (image === marker) {
          assert.equal(sx, 2 * HERO_ATTACK_CELL.w);
          assert.equal(sy, face * HERO_ATTACK_CELL.h);
          draws.push('body');
        }
      },
      clip() { draws.push('clip'); },
      createLinearGradient: () => ({ addColorStop() {} }),
    }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
    const snapshot = structuredClone(wave);
    drawField(ctx, art, state, layout, view);
    assert.deepEqual(draws, ['body', 'wave', 'muzzle']);
    assert.deepEqual(wave, snapshot, 'rendering must not change the projectile or its hit timing');
    state.action('pause');
    state.advance(.18);
    draws.length = 0;
    drawField(ctx, art, state, layout, view);
    assert.deepEqual(draws, ['body', 'wave', 'muzzle']);
  }
});

test('a point-blank projected turn cannot paint the exit backwards, then the art rejoins the flight', () => {
  const cast: HeroCast = { hero, x: 350, y: 800, dirX: 0, dirY: -1, targetDistance: 15, projectileY: 742 };
  const wave: Projectile = { kind: 'wave', x: 350, y: 750, dirX: 0, dirY: 1, team: 'ally', targetId: 'target',
    damage: 4, speed: 580, traveled: 20, style: 'wind', heroCast: cast };
  const socket = heroCastSocket(cast);
  const pose = heroWavePose(Object.freeze(wave))!;
  assert.ok(pose.dirY < 0 && pose.depthY > cast.y);
  assert.ok(pose.y <= socket.y);
  const later = heroWavePose({ ...wave, x: 360, y: 660, dirY: -1, traveled: 90 })!;
  assert.deepEqual([later.x, later.y, later.dirX, later.dirY], [360, 660, 0, -1]);
  assert.ok(later.depthY > cast.y, 'the effect remains in front of its caster after release');
});

test('point-blank north release paints the live atlas and flash forward even if the hit ray projects back', () => {
  for (const team of ['ally', 'enemy'] as const) {
    const state = scene(team, 0, -14);
    // Use a short target's hit-center height and pin the fixture in overlap.
    state.combat.soldiers[1].recruitedAt = 0;
    for (let i = 0; i < 45 && !state.combat.projectiles.length; i++) state.advance(COMBAT_STEP);
    const [wave] = state.combat.projectiles;
    assert.ok(wave?.heroCast && wave.heroWave);
    const socket = heroVisualCastSocket(wave.heroCast);
    assert.ok(wave.dirY >= 0, 'target hit center projects below the raised hand');
    assert.equal(heroReleaseDirection(socket, wave), socket);
    const cues = state.combat.heroSkillCues;
    const muzzle = cues.find(cue => cue.kind === 'muzzle');
    assert.ok(muzzle && muzzle.dirY < 0 && muzzle.depthY > wave.heroCast.y);
    const snapshot = structuredClone(wave);
    let x = 0, y = 0, angle = 0;
    const draws: { x: number; y: number; angle: number }[] = [];
    const ctx = new Proxy({
      translate(nextX: number, nextY: number) { x = nextX; y = nextY; },
      rotate(nextAngle: number) { angle = nextAngle; },
      drawImage(image: CanvasImageSource) { if (image === skill) draws.push({ x, y, angle }); },
      clip() { assert.fail('do not mask the full-size skill at the weapon plane'); },
    }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
    drawField(ctx, art, state, layout, view);
    assert.deepEqual(draws, Array(2).fill({ x: socket.x, y: socket.y, angle: -Math.PI / 2 }));
    assert.deepEqual(wave, snapshot);
    const target = state.combat.soldiers[1];
    const before = target.hp;
    state.advance(COMBAT_STEP * 2);
    assert.ok(target.hp < before, 'release art does not change the existing close-range hit');
  }
});

test('close lightning bends forward from the spear before reaching its real target', () => {
  const link = {} as CanvasImageSource, muzzle = {} as CanvasImageSource;
  const centers: number[][] = [];
  const angles: number[] = [];
  const ctx = new Proxy({
    translate(x: number, y: number) { centers.push([x, y]); },
    rotate(angle: number) { angles.push(angle); },
    clip() { assert.fail('the bent link is not clipped'); },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const cue = { x: 350, y: 750, dirX: 0, dirY: -1, style: 'thunder', kind: 'chain', at: 2,
    startedAt: 2, until: 7, depthY: 801, nodes: [{ x: 350, y: 761 }] } as const;
  drawHeroSkillCue(ctx, { thunder: link, muzzle }, cue, cue.at);
  assert.equal(centers.length, 3, 'two link segments and a muzzle');
  assert.ok(centers[0][1] < cue.y && angles[0] < 0);
  const bend = centers[0].map((value, index) => value * 2 - [cue.x, cue.y][index]);
  const end = centers[1].map((value, index) => value * 2 - bend[index]);
  assert.deepEqual(end, [cue.nodes[0].x, cue.nodes[0].y]);
  assert.deepEqual(centers[2], [cue.x, cue.y]);
  assert.equal(angles[2], -Math.PI / 2);
});

test('a weapon charge stays in front of the actor in every facing', () => {
  const state = scene('ally', -120, 0);
  const [unit] = state.combat.soldiers;
  unit.swingAt = 1 + unit.stats.windup / 2;
  const positions: number[][] = [];
  const ctx = new Proxy({ translate: (x: number, y: number) => positions.push([x, y]) }, {
    get: (target, key) => key in target ? Reflect.get(target, key) : () => {},
  }) as unknown as CanvasRenderingContext2D;
  for (const [aimX, aimY, layer] of [[-1, 0, 'front'], [1, 0, 'front'], [0, -1, 'front']] as const) {
    Object.assign(unit, { aimX, aimY });
    positions.length = 0;
    drawAttackCharge(ctx, unit, 1, layer === 'behind' ? 'front' : 'behind', unit, art.heroSkills);
    assert.equal(positions.length, 0);
    drawAttackCharge(ctx, unit, 1, layer, unit, art.heroSkills);
    assert.equal(positions.length, 1);
    if (aimX) assert.equal(Math.sign(positions[0][0] - unit.x), aimX);
  }
});

test('all nine heroes charge in front on both teams and all eight directions', () => {
  const heroes = Object.keys(HERO_SKILL_PRESETS) as (keyof typeof HERO_SKILL_PRESETS)[];
  const directions = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]] as const;
  const skills = Object.fromEntries(Object.values(HERO_SKILL_PRESETS).map(p => [p.active.currentFx, marker]));
  const chargeArt = { ...skills, 'petal-charge': marker };
  for (const team of ['ally', 'enemy'] as const) for (const hero of heroes) for (const [aimX, aimY] of directions) {
    const state = scene(team, 120, 0);
    const unit = state.combat.soldiers[0];
    Object.assign(unit, { hero, aimX, aimY, swingAt: 1 + unit.stats.windup / 2 });
    let draws = 0;
    const ctx = new Proxy({ drawImage() { draws++; } }, {
      get: (target, key) => key in target ? Reflect.get(target, key) : () => {},
    }) as unknown as CanvasRenderingContext2D;
    drawAttackCharge(ctx, unit, 1, 'behind', unit, chargeArt);
    assert.equal(draws, 0, `${hero} ${team} ${aimX},${aimY}: behind`);
    drawAttackCharge(ctx, unit, 1, 'front', unit, chargeArt);
    assert.ok(draws > 0, `${hero} ${team} ${aimX},${aimY}: front`);
  }
});

test('all projectile heroes retain foreground depth through flight in eight directions', () => {
  const directions = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]] as const;
  for (const hero of Object.keys(HERO_SKILL_PRESETS) as (keyof typeof HERO_SKILL_PRESETS)[]) {
    if (hero === 'hero-zhang-fei') continue; // His chain uses a foreground cue, not a projectile.
    for (const team of ['ally', 'enemy'] as const) for (const [x, y] of directions) for (const distance of [0, 30, 120, 260]) {
      const length = Math.hypot(x, y), dirX = x / length, dirY = y / length;
      const cast: HeroCast = { hero, x: 350, y: 800, dirX, dirY, targetDistance: 120, projectileY: 760 };
      const shot: Projectile = { kind: 'wave', x: 350 + dirX * distance, y: 760 + dirY * distance,
        dirX, dirY, team, targetId: 'target', damage: 4, speed: 580, traveled: distance, style: 'wind', heroCast: cast };
      assert.ok(heroWavePose(shot)!.depthY > cast.y, `${hero} ${team} ${x},${y} at ${distance}`);
    }
  }
});


const unchangedOrigins = {
  'hero-zhuge-liang': [[35,-54],[37,-52],[36,-47],[33,-40],[-5,-17],[-30,-23],[-48,-41],[-41,-53]],
  'hero-zhou-yu': [[37,-56],[46,-60],[48,-41],[35,-31],[-6,-15],[-32,-20],[-48,-35],[-45,-60]],
  'hero-lu-bu': [[48,-52],[50,-59],[66,-48],[44,-34],[2,-15],[-40,-12],[-59,-35],[-55,-57]],
  'hero-liu-bei': [[23,-50],[36,-63],[43,-45],[39,-33],[0,-18],[-31,-22],[-44,-34],[-45,-56]],
  'hero-guan-yu': [[50,-47],[61,-63],[74,-57],[57,-43],[-15,-11],[-33,-13],[-69,-26],[-51,-49]],
  'hero-diao-chan': [[33,-55],[43,-49],[46,-44],[37,-38],[0,-19],[-25,-25],[-43,-41],[-47,-57]],
  'hero-sima-yi': [[35,-59],[39,-65],[43,-45],[35,-39],[-2,-14],[-39,-28],[-52,-41],[-49,-58]],
  'hero-cao-cao': [[35,-60],[45,-65],[51,-48],[44,-28],[-2,-13],[-29,-15],[-53,-34],[-54,-60]],
} as const;
// Release coordinates in the corrected atlas; the physical origin table above stays fixed.
const measuredReleaseSockets: Partial<Record<keyof typeof unchangedOrigins, readonly (readonly [number, number])[]>> = {
  'hero-zhuge-liang': [[30,-60],[32,-54],[32,-37],[18,-24],[-12,-31],[-27,-26],[-33,-34],[-23,-58]],
  'hero-zhou-yu': [[29,-69],[38,-61],[21,-41],[7,-32],[-23,-41],[-40,-61],[-36,-43],[-34,-66]],
  'hero-guan-yu': [[23,-31],[48,-63],[42,-18],[51,-2],[-1,-7],[-46,-10],[-47,-16],[-59,-51]],
};
for (const caster of Object.keys(unchangedOrigins) as (keyof typeof unchangedOrigins)[]) test(`${caster} casts visibly from the replacement art without changing the hit path`, () => {
  const scale = GENERAL_SCALE * HERO_ATLAS_SCALE;
  const dirs = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]] as const;
  const sockets = unchangedOrigins[caster];
  const style = HERO_SKILL_PRESETS[caster].active.currentFx;
  const releaseBudget = Math.ceil((HERO_SKILLS[style].windup ?? 0) / COMBAT_STEP) + 50;
  for (const team of ['ally', 'enemy'] as const) for (const [i, [dx, dy]] of dirs.entries()) {
    const state = scene(team, dx * 125, dy * 125, caster);
    for (let step = 0; step < releaseBudget && !state.combat.projectiles.length; step++) state.advance(COMBAT_STEP);
    const [shot] = state.combat.projectiles;
    assert.ok(shot?.heroCast);
    assert.equal(shot.traveled, 0);
    const cast = shot.heroCast;
    const hand = heroVisualCastSocket(cast);
    const [oldX, oldY] = sockets[i];
    assert.ok(Math.abs(shot.x - cast.x - oldX * scale) < 1e-9);
    assert.ok(Math.abs(shot.y - cast.y - oldY * scale) < 1e-9);
    assert.notDeepEqual([hand.x, hand.y], [shot.x, shot.y]);
    const measured = measuredReleaseSockets[caster];
    if (measured) {
      const [x, y] = measured[i];
      const artScale = GENERAL_SCALE * heroAtlasRenderScale(caster);
      assert.deepEqual([hand.x, hand.y], [cast.x + x * artScale, cast.y + y * artScale]);
    }
    const muzzle = state.combat.heroSkillCues.find(cue => cue.kind === 'muzzle' && cue.style === style);
    assert.ok(muzzle);
    assert.deepEqual([muzzle.x, muzzle.y], [hand.x, hand.y]);
    const pose = heroWavePose(shot)!;
    assert.ok(Math.abs(pose.x - hand.x) < 1e-9 && Math.abs(pose.y - hand.y) < 1e-9);
    const far = { ...shot, traveled: 160, x: shot.x + shot.dirX * 160, y: shot.y + shot.dirY * 160 };
    assert.deepEqual([heroWavePose(far)!.x, heroWavePose(far)!.y], [far.x, far.y]);
  }
});
