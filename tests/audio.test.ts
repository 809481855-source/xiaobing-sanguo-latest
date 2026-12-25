import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { BattleAudio } from '../src/battle/audio/audio.ts';
import type { Cue } from '../src/battle/audio/audio.ts';
import { AUDIO_SETTINGS_KEY, LEGACY_MUTE_KEY, restoreAudioSettings } from '../src/battle/audio/settings.ts';
import { combatCues } from '../src/battle/audio/combat-cues.ts';
import { HERO_SKILL_PRESETS } from '../src/battle/combat/skill-presets.ts';
import { BATTLE_FORMATION } from './fixtures/battle.ts';
import { ChallengeCombat } from '../src/challenge/combat.ts';
import { CombatSimulation } from '../src/battle/combat/simulation.ts';
import { createWechatAudio } from '../src/platform/wechat-audio.ts';
import { readGameWav } from '../src/platform/game-wav.ts';
import { audioBank } from '../src/resources.ts';

const audioDir = new URL('../assets/audio/', import.meta.url);
test('only the 19 mono PCM tracks are shipped and they fit the memory budget', () => {
  let bytes = 0;
  const entries = Object.entries(audioBank);
  assert.equal(entries.length, 19);
  for (const [key, clip] of entries) {
    const file = readFileSync(new URL(clip.file, audioDir));
    const pcm = readGameWav(Uint8Array.from(file).buffer, clip.samples);
    assert.equal(Math.round(1000 * clip.samples / 22050), clip.durationMs);
    assert.ok(key === 'camp' || key === 'battle' || clip.durationMs <= 240);
    if (key === 'camp' || key === 'battle') {
      assert.equal(clip.samples, Math.round(16 * 60 * 22050 * (key === 'camp' ? 3 / 116 : 4 / 132)));
      assert.ok(Math.abs(pcm.getInt16(0, true) - pcm.getInt16(pcm.byteLength - 2, true)) < 132);
    }
    if (key.startsWith('ui-')) assert.ok(clip.durationMs <= 160);
    assert.equal(pcm.byteLength, clip.samples * 2);
    bytes += clip.samples * 4;
  }
  assert.ok(bytes < 4.8 * 1024 * 1024);
  assert.deepEqual(readdirSync(audioDir).sort(), ['manifest.json', ...entries.map(([, value]) => value.file)].sort());
});

function fixture() {
  let now = 0;
  const events: string[] = [];
  const scheduled: Array<[string, number]> = [];
  const audio = new BattleAudio({
    now: () => now,
    createVoice(bus) {
      events.push(`create:${bus}`);
      return {
        start: (path, _loop, _gain, delay = 0) => { const file = path.split('/').at(-1)!; events.push(`start:${file}`); scheduled.push([file, delay]); },
        setVolume: () => {},
        resume: () => events.push(`resume:${bus}`),
        pause: () => events.push(`pause:${bus}`),
        stop: () => events.push(`stop:${bus}`),
      };
    },
  });
  return { audio, events, scheduled, tick: (time: number) => { now = time; }, starts: () => events.filter(event => event.startsWith('start:')) };
}

test('login and menu retain one loop; timed hits stay distinct even in a catch-up frame', () => {
  const { audio, events, scheduled, tick } = fixture();
  audio.playFrame([{ at: 0, cue: 'hero-hit' }]);
  assert.deepEqual(events, []);
  audio.activate();
  audio.enter('settings');
  audio.enter('menu');
  audio.enter('ready');
  assert.deepEqual(scheduled, [['camp-wind-over-gate.wav', 0]]);
  audio.enter('running');
  audio.playFrame([
    { at: 1, cue: 'skill-twin' }, { at: 1, cue: 'cannon-fire' },
    { at: 1, cue: 'hero-hit' }, { at: 1.05, cue: 'hero-hit' },
    { at: 1.05, cue: 'cannon-blast' }, { at: 1.05, cue: 'skill-wind' },
  ]);
  tick(65);
  audio.playFrame([{ at: 1.08, cue: 'hero-hit' }]);
  assert.deepEqual(scheduled.slice(1), [
    ['battle-flags-on-the-pass.wav', 0], ['new-release-twin.wav', 0], ['combat-cannon-fire.wav', 0],
    ['combat-hero-contact.wav', 0], ['combat-hero-contact.wav', 50], ['combat-cannon-blast.wav', 50],
    ['combat-hero-contact.wav', 15],
  ]);
  audio.setVisible(false);
  assert.deepEqual(events.slice(-5), ['stop:skill', 'stop:cannon', 'stop:hit', 'stop:blast', 'pause:music']);
  audio.enter('paused');
  audio.setVisible(true);
  audio.enter('running');
  assert.equal(events.at(-1), 'resume:music');
  audio.toggle('effects');
  audio.playFrame([{ at: 1.15, cue: 'hero-hit' }]);
  assert.equal(scheduled.length, 8);
});

test('native host binds each file once and keeps independent settings', () => {
  const storage = new Map<string, unknown>([[LEGACY_MUTE_KEY, true]]);
  const sources: string[] = [];
  const started: string[] = [];
  const audio = createWechatAudio({
    createInnerAudioContext() {
      let path = '';
      return { set src(value) { path = value; sources.push(value); }, get src() { return path; },
        loop: false, volume: 0, play() { started.push(path); }, pause() {}, stop() {} };
    },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => { storage.set(key, value); },
  })!;
  assert.deepEqual(audio.settings, restoreAudioSettings(undefined, true));
  audio.activate();
  audio.enter('menu');
  audio.toggle('music');
  audio.setVolume('music', 55);
  audio.enter('running');
  audio.enter('menu');
  assert.deepEqual(storage.get(AUDIO_SETTINGS_KEY), { music: { enabled: true, volume: 55 }, effects: { enabled: false, volume: 100 } });
  assert.deepEqual(sources, ['assets/audio/camp-wind-over-gate.wav', 'assets/audio/battle-flags-on-the-pass.wav']);
  assert.deepEqual(started, [...sources, sources[0]]);
  assert.equal(createWechatAudio({}), undefined);
});

test('nine true releases, shared skill contact by timestamp, and two distinct cannon events', () => {
  const base = { elapsed: 2, carts: {}, impacts: [], shellMisses: [] } satisfies Parameters<typeof combatCues>[0];
  const near = { x: 0, y: 0, at: 1.9 } as const;
  const contact = { ...near, kind: 'wave', target: 'soldier', team: 'ally', targetId: 'target', damage: 7 } as const;
  const shot = { cannon: { flash: { ...near } } } as CombatSimulation['carts']['ally'];
  const heard = new Set<Cue>();
  for (const { active } of Object.values(HERO_SKILL_PRESETS)) {
    const muzzle = { ...near, kind: 'muzzle', style: active.currentFx, dirX: 0, dirY: 1, depthY: 0 } as const;
    const [release] = combatCues({ ...base, heroSkillCues: [muzzle] }, 1.8);
    assert.ok(release.cue.startsWith('skill-'));
    heard.add(release.cue);
    assert.deepEqual(combatCues({ ...base, heroSkillCues: [muzzle] }, 1.9), []);
    const dissolve = { ...muzzle, kind: 'dissolve', core: true } as const;
    const chain = { ...muzzle, kind: 'chain', startedAt: 1.5, until: 2, nodes: [] } as const;
    assert.deepEqual(combatCues({ ...base, heroSkillCues: [dissolve, chain] }, 1.8), []);
    assert.deepEqual(combatCues({ ...base, impacts: [contact, { ...contact, style: active.currentFx, damage: 0 }] }, 1.8), []);
    const a = { ...contact, style: active.currentFx };
    const shell = { ...contact, kind: 'shell', at: 1.95 } as const;
    assert.deepEqual(combatCues({ ...base, carts: { ally: shot, enemy: shot }, heroSkillCues: [muzzle],
      impacts: [a, { ...a, targetId: 'same-tick' }, shell, { ...a, at: 2 }],
      shellMisses: [{ ...shell, dirX: 0, dirY: 1 }, { ...shell, at: 1.98, dirX: 0, dirY: 1 }] }, 1.8), [
      { at: 1.9, cue: 'hero-hit' }, { at: 1.9, cue: 'cannon-fire' }, release,
      { at: 1.95, cue: 'cannon-blast' }, { at: 1.98, cue: 'cannon-blast' }, { at: 2, cue: 'hero-hit' },
    ]);
  }
  assert.equal(heard.size, 9);
});

function addStationaryTarget(combat: CombatSimulation | ChallengeCombat, hero: boolean, id: string) {
  const unit = combat.soldiers.find(body => body.id === id)!;
  unit.stats = { ...unit.stats, moveSpeed: 0 };
  unit.readyAt = Infinity;
  assert.equal(!!unit.hero, hero);
}

class AudioChallenge extends ChallengeCombat {
  protected override beforeAttacks() {}
  addTarget(hero: boolean) {
    const commander = this.commanders!.ally;
    commander.nextWaveAt = this.carts.ally.cannon!.readyAt = Infinity;
    const spawn = { team: 'enemy', troop: 'guard', x: 360, y: 700, maxHp: 1000,
      ...(hero && { hero: 'hero-guan-yu' as const }) } as const;
    return this.roster.spawnRecruit(spawn, 0).id;
  }
}

for (const mode of ['versus', 'challenge'] as const) {
  for (const heroTarget of [false, true]) {
    test(`${mode}: actual skill release and ${heroTarget ? 'hero' : 'troop'} damage use the shared audio rules`, () => {
      const caster = { id: 'caster', team: 'ally', hero: 'hero-zhuge-liang', troop: 'archer', x: 360, y: 1175 } as const;
      const target = { id: 'target', team: 'enemy', troop: 'guard', x: 360, y: 700, maxHp: 1000,
        ...(heroTarget && { hero: 'hero-guan-yu' as const }) } as const;
      const combat = mode === 'challenge' ? new AudioChallenge([caster], () => .5) : new CombatSimulation({
        soldiers: [caster, target], carts: { ally: { ...BATTLE_FORMATION.carts.ally, cannon: undefined },
          enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
      }, () => .5);
      const targetId = combat instanceof AudioChallenge ? combat.addTarget(heroTarget) : target.id;
      addStationaryTarget(combat, heroTarget, targetId);
      let cast = false, damaged = false;
      for (let i = 0; i < 300 && !damaged; i++) {
        const before = combat.elapsed;
        combat.step();
        const cues = combatCues(combat, before);
        if (cues.some(c => c.cue === 'skill-wind')) cast = true;
        if (combat.impacts.some(hit => hit.targetId === targetId && hit.at > before && hit.style === 'wind')) {
          assert.ok(cast);
          assert.ok(cues.some(c => c.cue === 'hero-hit'));
          damaged = true;
        }
      }
      assert.ok(cast && damaged);
    });
  }
}

test('a real shell fires, then explodes once on contact whether it hits a unit or the ground', () => {
  for (const targetFalls of [false, true]) {
    const sim = new CombatSimulation({ carts: { ...BATTLE_FORMATION.carts,
      enemy: { ...BATTLE_FORMATION.carts.enemy, cannon: undefined } },
      soldiers: [{ id: 'target', hero: 'hero-lu-bu', troop: 'guard', team: 'enemy', x: 350, y: 1045, maxHp: 200 }],
    }, () => .5);
    sim.soldiers[0].readyAt = 10;
    const heard: Cue[] = [];
    for (let i = 0; i < 120 && !heard.includes('cannon-blast'); i++) {
      const before = sim.elapsed;
      sim.step();
      for (const { cue } of combatCues(sim, before)) {
        if (cue === 'cannon-fire' || cue === 'cannon-blast') heard.push(cue);
      }
      if (targetFalls && sim.projectiles.some(p => p.kind === 'shell')) sim.soldiers[0].hp = 0;
    }
    assert.deepEqual(heard, ['cannon-fire', 'cannon-blast']);
    assert.equal(sim.impacts.some(x => x.kind === 'shell'), !targetFalls);
    assert.equal(sim.shellMisses.length > 0, targetFalls);
  }
});

test('a dense catch-up frame keeps every distinct skill hit time, not 200 per-target plays', () => {
  const impacts = Array.from({ length: 15 }, (_, i) => Array.from({ length: 200 }, (_, j) => ({
    at: 1 + i / 60, targetId: String(j), kind: 'wave', target: 'soldier', style: 'jade', team: 'ally', damage: 20, x: 0, y: 0,
  } as const))).flat();
  const cues = combatCues({ elapsed: 1.24, carts: {}, impacts, shellMisses: [] }, .99);
  assert.equal(cues.length, 15);
  assert.ok(cues.every((cue, i) => cue.cue === 'hero-hit' && cue.at === 1 + i / 60));
});

test('story-machine thunder obeys effects and visibility settings and reuses the skill voice', () => {
  const { audio, starts, events } = fixture();
  audio.playPortalThunder();
  assert.equal(starts().length, 0);
  audio.activate(); audio.enter('menu'); audio.playPortalThunder(); audio.playPortalThunder();
  assert.equal(starts().filter(s => s === 'start:new-release-thunder.wav').length, 2);
  assert.equal(events.filter(s => s === 'create:skill').length, 1);
  audio.setVisible(false); audio.playPortalThunder();
  audio.setVisible(true); audio.toggle('effects'); audio.playPortalThunder();
  assert.equal(starts().filter(s => s === 'start:new-release-thunder.wav').length, 2);
});
