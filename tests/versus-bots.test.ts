import assert from 'node:assert/strict';
import test from 'node:test';
import { TEAMS } from '../src/battle/catalog.ts';
import { createBattleFormation, draftPlayerGenerals } from '../src/battle/combat/formation.ts';
import { HERO_CARD_ACTIONS, HERO_REFRESH_COST, LORD_UPGRADE_COST, STARTING_GOLD } from '../src/battle/combat/player-progression.ts';
import { botRandom, matchVersusBot, VERSUS_BOTS } from '../src/battle/combat/versus-bots.ts';
import { BattleState } from '../src/battle/state.ts';
import { ChallengeState } from '../src/challenge/state.ts';

const start = (state: BattleState) => {
  state.action('start');
  for (let i = 0; i < 3; i++) state.advance(.25);
};
const heroes = (state: BattleState, team: typeof TEAMS[number]) => state.combat.soldiers.filter(unit => unit.team === team && unit.hero);

test('there are 100 matchable local opponents; bots recruit from cards and retry matches a new one', () => {
  assert.equal(VERSUS_BOTS.length, 100);
  assert.equal(new Set(VERSUS_BOTS.map(bot => bot.id)).size, 100);
  assert.equal(new Set(VERSUS_BOTS.map(bot => bot.name)).size, 100);
  assert.equal(new Set(VERSUS_BOTS.map(bot => draftPlayerGenerals(botRandom(bot.seed), 'enemy').map(spawn => spawn.hero).join(','))).size, 100);
  assert.deepEqual(VERSUS_BOTS.map((_, i) => matchVersusBot(() => (i + .5) / 100)), VERSUS_BOTS);
  const state = new BattleState(undefined, () => () => .45, true);
  const first = state.opponent!;
  assert.equal(state.enemyNickname, first.name);
  const lineup = state.alliedGenerals;
  start(state);
  assert.equal(heroes(state, 'enemy').length, 0);
  const side = state.combat.progressions.enemy!;
  while (!side.cards.length && state.elapsed < 3) state.advance(.25);
  assert.equal(side.coins, 0);
  assert.equal(side.cards.length, 3);
  const choices = side.cards.map(card => card.hero);
  while (!heroes(state, 'enemy').length && state.elapsed < 5) state.advance(.25);
  assert.equal(heroes(state, 'enemy')[0]?.id, 'enemy-general-3');
  assert.ok(choices.includes(heroes(state, 'enemy')[0].hero!));
  state.action('pause');
  state.action('resume');
  assert.equal(state.opponent, first);
  state.combat.carts.enemy.hp = 0;
  state.advance(.25);
  assert.equal(state.phase, 'won');
  state.action('retry');
  assert.notEqual(state.opponent?.id, first.id);
  assert.deepEqual(state.alliedGenerals, lineup);
  assert.equal(state.combat.progressions.enemy?.coins, STARTING_GOLD);
  assert.equal(state.combat.progressions.enemy?.lordLevel, 1);
});

test('either side can send the same validated player commands, without a bot or a shared wallet', () => {
  const setup = createBattleFormation(() => .3, null, true);
  const state = new BattleState(setup, () => () => .3);
  assert.equal(state.opponent, undefined);
  assert.equal(state.actForTeam('enemy', 'upgrade-lord'), false);
  start(state);
  const { ally, enemy } = state.combat.progressions;
  assert.ok(ally && enemy);
  for (const team of TEAMS) {
    assert.deepEqual(heroes(state, team), []);
    assert.equal(state.combat.progressions[team]?.coins, STARTING_GOLD);
    assert.ok(state.actForTeam(team, 'refresh-heroes'));
    assert.ok(state.actForTeam(team, 'hero-card-1'));
    assert.deepEqual(heroes(state, team).map(unit => unit.id), [`${team}-general-3`]);
    assert.equal(state.combat.progressions[team]?.coins, 0);
  }
  const { muzzles: _ally, lofted: _allyArc, ...allyGun } = setup.carts.ally.cannon!;
  const { muzzles: _enemy, lofted: enemyArc, ...enemyGun } = setup.carts.enemy.cannon!;
  assert.deepEqual(enemyGun, allyGun);
  assert.ok(enemyArc);
  ally.coins = 80;
  assert.equal(state.actForTeam('enemy', 'upgrade-lord'), false);
  assert.equal(ally.coins, 80);
  enemy.coins = LORD_UPGRADE_COST + HERO_REFRESH_COST * 2 - 1;
  for (const team of TEAMS) {
    assert.ok(state.actForTeam(team, 'upgrade-lord'));
    assert.ok(state.actForTeam(team, 'refresh-heroes'));
  }
  assert.equal(ally.coins, 0);
  assert.equal(enemy.coins, 29);
  const choose = (team: typeof TEAMS[number], kind: 'recruit' | 'upgrade') => {
    const side = state.combat.progressions[team]!;
    const index = side.cards.findIndex(card => card.kind === kind);
    assert.ok(index >= 0 && side.cards[index].slotId.startsWith(`${team}-`));
    assert.ok(state.actForTeam(team, HERO_CARD_ACTIONS[index]));
  };
  choose('ally', 'recruit');
  assert.ok(enemy.cards.length);
  choose('enemy', 'recruit');
  assert.deepEqual(heroes(state, 'enemy').map(unit => unit.id), ['enemy-general-3', 'enemy-general-2']);
  assert.equal(state.actForTeam('enemy', 'refresh-heroes'), false);
  enemy.coins++;
  assert.ok(state.actForTeam('enemy', 'refresh-heroes'));
  choose('enemy', 'upgrade');
  assert.ok(heroes(state, 'enemy').some(hero => hero.heroLevel === 2));
  assert.ok(heroes(state, 'ally').every(hero => (hero.heroLevel ?? 1) === 1));
  assert.equal(enemy.coins, 0);
  const challenge = new ChallengeState(() => .3, true);
  challenge.action('start');
  assert.ok(challenge.combat.progressions.ally);
  assert.equal(challenge.combat.progressions.enemy, undefined);
});

test('the matchmaking bot actually opens a slot and recruits using gold earned in a live battle', () => {
  // Use seeded drops and leave time for the slower troops to meet and earn both purchases.
  const state = new BattleState(undefined, () => botRandom(10), true);
  start(state);
  const side = state.combat.progressions.enemy!;
  const drops = new Map<string, number>();
  while (state.phase === 'running' && state.elapsed < 100 && heroes(state, 'enemy').length < 2) {
    state.advance(.25);
    for (const death of state.combat.deaths) if (death.killer === 'enemy') drops.set(death.id, death.coins ?? 0);
  }
  assert.equal(side.lordLevel, 2);
  assert.equal(heroes(state, 'enemy').length, 2);
  const earned = [...drops.values()].reduce((total, value) => total + value, 0);
  assert.equal(STARTING_GOLD + earned - side.coins, LORD_UPGRADE_COST + HERO_REFRESH_COST * 2);
  assert.equal(state.combat.progression?.lordLevel, 1);
});
