import type { HeroSprite, Team } from '../catalog.ts';
import type { CommanderStats } from './config.ts';

type HeroActivePreset = Readonly<{
  id: `hero.${string}`;
  name: string;
  delivery: 'barrage' | 'channel';
  intent: string;
  currentFx: string;
}>;

type HeroSupportPreset = Readonly<{
  id: `support.${string}`;
  name: string;
  effect: 'damage-up' | 'damage-reduction' | 'shield';
  trigger: 'repeated-target' | 'target-wounded' | 'target-healthy' | 'distant-hit' |
    'active-windup' | 'active-hit' | 'incoming-melee' | 'incoming-projectile' |
    'first-incoming-hit' | 'low-health' | 'after-deploy';
  intent: string;
}>;

type HeroSkillPreset = Readonly<{
  active: HeroActivePreset;
  supports: readonly [HeroSupportPreset, HeroSupportPreset];
}>;

/** Active slots bind the automatic combat art. Support effects are design presets only. */
export const HERO_SKILL_PRESETS = {
  'hero-liu-bei': {
    active: { id: 'hero.liu-bei-twin-slash', name: '雌雄交斩', delivery: 'barrage', currentFx: 'twin', intent: '双股剑射出青白交错的飞刃。' },
    supports: [
      { id: 'support.liu-bei-follow-through', name: '双锋并进', effect: 'damage-up', trigger: 'repeated-target', intent: '连续命中同一目标时强化后续剑斩。' },
      { id: 'support.liu-bei-stand-fast', name: '仁心固守', effect: 'damage-reduction', trigger: 'low-health', intent: '自身低血量时获得短时减伤。' },
    ],
  },
  'hero-cao-cao': {
    active: { id: 'hero.cao-cao-break-line', name: '倚天断阵', delivery: 'barrage', currentFx: 'iron', intent: '倚天剑射出冷蓝色重剑气。' },
    supports: [
      { id: 'support.cao-cao-exploit', name: '乘虚', effect: 'damage-up', trigger: 'target-wounded', intent: '主动技能对残血目标增伤。' },
      { id: 'support.cao-cao-parry', name: '横剑御敌', effect: 'damage-reduction', trigger: 'incoming-melee', intent: '受到近战攻击时减伤。' },
    ],
  },
  'hero-guan-yu': {
    active: { id: 'hero.guan-yu-crescent', name: '青龙月牙斩', delivery: 'barrage', currentFx: 'jade', intent: '偃月刀射出青金月牙飞刃。' },
    supports: [
      { id: 'support.guan-yu-dragging-blade', name: '拖刀蓄势', effect: 'damage-up', trigger: 'repeated-target', intent: '持续压制同一目标时强化主动斩击。' },
      { id: 'support.guan-yu-steady-stance', name: '青龙护体', effect: 'damage-reduction', trigger: 'active-windup', intent: '重斩蓄势期间减伤。' },
    ],
  },
  'hero-zhang-fei': {
    active: { id: 'hero.zhang-fei-thunder-slam', name: '雷霆锁链', delivery: 'channel', currentFx: 'thunder', intent: '丈八蛇矛持续放出紫电，连锁最多十五名敌人。' },
    supports: [
      { id: 'support.zhang-fei-intimidate', name: '虎威', effect: 'damage-up', trigger: 'target-healthy', intent: '连锁电击对高血量敌人增伤，用于压制前排。' },
      { id: 'support.zhang-fei-iron-guard', name: '铁骨', effect: 'damage-reduction', trigger: 'incoming-melee', intent: '承受近战打击时减伤。' },
    ],
  },
  'hero-lu-bu': {
    active: { id: 'hero.lu-bu-halberd-break', name: '方天破阵', delivery: 'barrage', currentFx: 'halberd', intent: '方天画戟射出赤红戟芒。' },
    supports: [
      { id: 'support.lu-bu-duelist', name: '无双战意', effect: 'damage-up', trigger: 'repeated-target', intent: '持续攻击同一目标时叠加自身增伤。' },
      { id: 'support.lu-bu-guard-after-hit', name: '戟锋护身', effect: 'shield', trigger: 'active-hit', intent: '主动技能命中后为自身提供短时护盾。' },
    ],
  },
  'hero-zhuge-liang': {
    active: { id: 'hero.zhuge-liang-blue-orbits', name: '八阵风刃', delivery: 'barrage', currentFx: 'wind', intent: '羽扇推出青蓝风刃弹幕。' },
    supports: [
      { id: 'support.zhuge-liang-tailwind', name: '借东风', effect: 'damage-up', trigger: 'distant-hit', intent: '风刃飞到较远距离才命中时额外增伤。' },
      { id: 'support.zhuge-liang-ward', name: '八阵护身', effect: 'shield', trigger: 'after-deploy', intent: '上阵时获得一次短时护盾。' },
    ],
  },
  'hero-sima-yi': {
    active: { id: 'hero.sima-yi-shadow-tide', name: '玄影暗潮', delivery: 'barrage', currentFx: 'shadow', intent: '向目标发射带暗紫拖尾的暗潮弹。' },
    supports: [
      { id: 'support.sima-yi-execute', name: '噬影', effect: 'damage-up', trigger: 'target-wounded', intent: '暗潮对残血目标增伤。' },
      { id: 'support.sima-yi-first-guard', name: '隐忍藏锋', effect: 'damage-reduction', trigger: 'first-incoming-hit', intent: '减免上阵后第一次收到的伤害。' },
    ],
  },
  'hero-diao-chan': {
    active: { id: 'hero.diao-chan-petal-blades', name: '落英花刃', delivery: 'barrage', currentFx: 'petal', intent: '发射展开成扇形的粉色花刃。' },
    supports: [
      { id: 'support.diao-chan-echo-blade', name: '回旋落英', effect: 'damage-up', trigger: 'repeated-target', intent: '花刃连续命中同一目标时提高后续伤害。' },
      { id: 'support.diao-chan-sleeve-guard', name: '水袖避锋', effect: 'damage-reduction', trigger: 'incoming-projectile', intent: '降低受到的远程弹体伤害。' },
    ],
  },
  'hero-zhou-yu': {
    active: { id: 'hero.zhou-yu-flame-sweep', name: '赤焰横扫', delivery: 'barrage', currentFx: 'flame', intent: '向目标射出橙红火刃。' },
    supports: [
      { id: 'support.zhou-yu-embers', name: '余烬追击', effect: 'damage-up', trigger: 'active-hit', intent: '横扫命中后强化下一次对该目标的攻击。' },
      { id: 'support.zhou-yu-river-wind', name: '江风护势', effect: 'shield', trigger: 'active-windup', intent: '起手时获得只覆盖准备阶段的薄护盾。' },
    ],
  },
} as const satisfies Partial<Record<HeroSprite, HeroSkillPreset>>;

type AnyHeroActive = typeof HERO_SKILL_PRESETS[keyof typeof HERO_SKILL_PRESETS]['active'];
export type HeroAttackStyle = AnyHeroActive['currentFx'];

type CurrentLordEffect = NonNullable<CommanderStats['skill']>['kind'];
const LORD_ACTIVES = [
  { id: 'lord.cart-heal', name: '回血', effect: 'heal' },
  { id: 'lord.call-troops', name: '发号施令', effect: 'recruit' },
  { id: 'lord.double-cannon', name: '开炮', effect: 'cannon' },
] as const;
export const COMMANDER_SKILL_PRESETS = {
  ally: { actives: LORD_ACTIVES }, enemy: { actives: LORD_ACTIVES },
} as const satisfies Record<Team, { actives: typeof LORD_ACTIVES }>;
export const LORD_SKILL_NAMES = { heal: LORD_ACTIVES[0].name,
  recruit: LORD_ACTIVES[1].name, cannon: LORD_ACTIVES[2].name } as const;

/** Kept for the retired three-wave prototype only. */
export const CURRENT_COMMAND_SKILL_LABELS = { heal: '主公援护', reinforce: '魏武号令' } as const satisfies Record<CurrentLordEffect, string>;
