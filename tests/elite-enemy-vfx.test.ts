import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadBattleBaseArt } from '../src/battle/art.ts';
import type { Art } from '../src/battle/art.ts';
import { TROOP_FALL_TIME } from '../src/battle/combat/config.ts';
import { BattleRoster } from '../src/battle/combat/roster.ts';
import { drawField } from '../src/battle/field.ts';
import { battleLayout } from '../src/battle/layout.ts';
import { BattleState } from '../src/battle/state.ts';
import { TROOP_ATTACK_CELL as cell } from '../src/battle/troop-attack-atlas.ts';
import { ChallengeState } from '../src/challenge/state.ts';
import { atlasImageSource } from '../src/battle/trimmed-atlas.ts';
import { ELITE_ENEMY_IMAGES, RUNTIME_RESOURCES, TROOP_ATTACK_SOURCES, TROOP_IMAGES } from '../src/resources.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';

const [aura, run, attack, ordinary] = [{}, {}, {}, {}] as CanvasImageSource[];
const art: Art = {
  eliteEnemies: { aura, 'motion-guard': run, 'motion-lancer': run, 'attacks-guard': attack },
  troopMotion: { 'enemy-guard': ordinary, 'ally-guard': ordinary },
  troopAttacks: { 'enemy-guard': ordinary, 'ally-guard': ordinary },
};
const view = { width: 390, height: 844, dpr: 1 };
const layout = battleLayout(view);

function render() {
  const calls: { image: CanvasImageSource; alpha: number; rect: number[] }[] = [];
  const stack: number[] = [];
  const noopGradient = () => ({ addColorStop() {} });
  const canvas = {
    globalAlpha: 1,
    save() { stack.push(this.globalAlpha); },
    restore() { this.globalAlpha = stack.pop()!; },
    drawImage(image: CanvasImageSource, ...rect: number[]) { calls.push({ image, alpha: this.globalAlpha, rect }); },
    createLinearGradient: noopGradient, createRadialGradient: noopGradient,
  };
  const ctx = new Proxy(canvas, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {} }) as unknown as CanvasRenderingContext2D;
  return (state: ChallengeState | BattleState) => { calls.length = 0; drawField(ctx, art, state, layout, view); return calls.slice(); };
}

function sampleRoster() {
  return new BattleRoster({ carts: BATTLE_FORMATION.carts, soldiers: [
    { id: 'elite', team: 'enemy', troop: 'guard', x: 290, y: 600, elite: true },
    { id: 'normal', team: 'enemy', troop: 'guard', x: 350, y: 610 },
    { id: 'friend', team: 'ally', troop: 'guard', x: 370, y: 620, elite: true },
  ] }, () => .5).soldiers;
}

test('challenge draws the aura behind a red elite pose; versus and other soldiers use ordinary art', () => {
  const draw = render();
  for (const state of [new ChallengeState(() => .5), new BattleState(BATTLE_FORMATION)]) {
    state.action('start');
    const [elite, normal, friend] = sampleRoster();
    Object.assign(elite, { aimX: 1, aimY: 0, mode: 'windup', swingAt: state.elapsed + .01, targetId: friend.id });
    state.combat.soldiers.splice(0, state.combat.soldiers.length, elite, normal, friend);
    const calls = draw(state);
    assert.deepEqual(calls.map(c => c.image), state instanceof ChallengeState ? [aura, attack, ordinary, ordinary] : [ordinary, ordinary, ordinary]);
    if (state instanceof ChallengeState) {
      assert.deepEqual(calls[1].rect.slice(0, 4), [cell.w, cell.h * 2, cell.w, cell.h]);
      assert.ok(calls[0].alpha > 0 && calls[0].alpha < calls[1].alpha);
      assert.equal(calls[1].alpha, calls[2].alpha);
    }
  }
});

test('a scheduled elite enters red, keeps that look while paused, then fades together with its aura on death', () => {
  const state = new ChallengeState(() => .01);
  state.action('start');
  for (let i = 0; i < 80 && !state.combat.soldiers.some(u => u.team === 'enemy' && u.elite); i++) state.advance(.05);
  const elite = state.combat.soldiers.find(u => u.team === 'enemy' && u.elite)!;
  assert.ok(elite.entry);
  // Use the real scheduled enemy, framed within the field for deterministic draw assertions.
  elite.y = 140;
  elite.entry.startY = 80;
  elite.entry.mergeY = 130;
  state.combat.soldiers.splice(0, state.combat.soldiers.length, elite);
  const draw = render();
  const initial = draw(state);
  assert.deepEqual(initial.map(c => c.image), [aura, run]);
  assert.equal(initial[0].rect[0], 0);
  assert.equal(state.action('pause'), true);
  state.advance(.25);
  assert.deepEqual(draw(state), initial);
  assert.equal(state.action('resume'), true);
  state.advance(.25);
  const next = draw(state);
  assert.equal(next[0].image, aura);
  assert.notEqual(next[0].rect[0], initial[0].rect[0]);

  const begin = state.elapsed;
  Object.assign(elite, { entry: undefined, hp: 0, fallAt: begin, mode: 'fallen' });
  const fallen = draw(state);
  assert.deepEqual(fallen.map(c => c.image), [aura, run]);
  state.advance(.25);
  state.advance(.25);
  const fading = draw(state);
  assert.deepEqual(fading.map(c => c.image), [aura, run]);
  assert.ok(fading[1].alpha > 0 && fading[1].alpha < fallen[1].alpha);
  assert.ok(fading[0].alpha < fallen[0].alpha);
  state.advance(TROOP_FALL_TIME - .5 + .03);
  assert.deepEqual(draw(state), []);
});

test('all elite PNGs are packaged and loadable; body variants preserve their source cell sizes', async () => {
  const paths = new Set<string>();
  const loaded = await loadBattleBaseArt(async path => { paths.add(path); return ordinary; });
  const size = async (path: string) => {
    const png = await readFile(new URL(`../${path}`, import.meta.url));
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };
  for (const [key, path] of ELITE_ENEMY_IMAGES) {
    assert.ok(paths.has(path));
    assert.equal(atlasImageSource(loaded.eliteEnemies?.[key]!), ordinary);
    assert.equal(RUNTIME_RESOURCES.find(asset => asset.path === path)?.mime, 'image/png');
    if (key === 'aura') assert.deepEqual(await size(path), [512, 128]);
    else {
      const motion = key.startsWith('motion-');
      const set = motion ? TROOP_IMAGES : TROOP_ATTACK_SOURCES;
      const original = set.find(([key2]) => key.endsWith(`-${key2.slice(6)}`) && key2.startsWith('enemy-'))!;
      assert.deepEqual(await size(motion ? path : `assets/battle/elite-enemy/${key}.png`), await size(original[1]));
    }
  }
});
