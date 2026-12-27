import guanYuAngles from '../../assets/battle/hero-directions/guan-yu/manifest.json' with { type: 'json' };
import hudManifest from '../../assets/battle/hud/manifest.json' with { type: 'json' };
import manifest from '../../assets/battle/sprites.json' with { type: 'json' };

import battleStart from '../../assets/battle/hud/battle-start.json' with { type: 'json' };

export const HUD_SPRITES = { ...hudManifest.sprites, ...battleStart.sprites };
export const BATTLE_START_SHADE = battleStart.shadeOpacity;
export type HudSprite = keyof typeof HUD_SPRITES;
export const HERO_SLOT_RECTS = hudManifest.slots;
export const HUD_DIGITS = hudManifest.digits;

export const DESIGN = { width: manifest.width, height: manifest.height };
export const SOLDIERS = ['cavalry', 'archer', 'lancer', 'guard'] as const;
export const TEAMS = ['ally', 'enemy'] as const;
export type Team = typeof TEAMS[number];
export const GENERAL_SLOTS = TEAMS.flatMap(team => HERO_SLOT_RECTS[team].map((rect, index) => ({
  id: `${team}-general-${index + 1}`, number: index + 1, team, rect,
  x: rect.x + rect.w / 2, y: rect.y + rect.h / 2,
})));
export type Troop = typeof SOLDIERS[number];
// The larger canvas is only sword clearance; retain the old world body scale.
export const LORD_SCALE_BASE = 202;
export const LORD_FRAME = { w: 272, h: 254, footX: 136, footY: 222 } as const;
export const LORD_ATTACK_ATLAS = 'lord-player-attacks';
// The atlas uses half-resolution cells, drawn in the exact same logical rectangle as the portraits.
export const LORD_ATTACK_CELL = { w: LORD_FRAME.w / 2, h: LORD_FRAME.h / 2 } as const;
const lordFrame = (name: string) => ({ file: `characters/lord/${name}.png`, x: 0, y: 0, ...LORD_FRAME });
export const LORD_PORTRAITS = {
  'lord-player': lordFrame('lord-player'),
  'lord-player-north': lordFrame('lord-player-north'),
  'lord-player-north-east': lordFrame('lord-player-north-east'),
  'lord-player-north-west': lordFrame('lord-player-north-west'),
  'lord-player-east': lordFrame('lord-player-east'),
  'lord-player-east-aim': lordFrame('lord-player-east-aim'),
  'lord-player-west': lordFrame('lord-player-west'),
  'lord-player-south-east': lordFrame('lord-player-south-east'),
  'lord-player-south-west': lordFrame('lord-player-south-west'),
};
export type LordPortrait = keyof typeof LORD_PORTRAITS;
export const HERO_DIRECTION_FRAMES = guanYuAngles.frames;
export type HeroDirectionSprite = keyof typeof HERO_DIRECTION_FRAMES;
export const SPRITES = {
  ...manifest.sprites,
  ...LORD_PORTRAITS,
  [LORD_ATTACK_ATLAS]: { file: `characters/lord/${LORD_ATTACK_ATLAS}.png`, x: 0, y: 0, w: LORD_ATTACK_CELL.w * 4, h: LORD_ATTACK_CELL.h * 8 },
  ...HERO_DIRECTION_FRAMES,
  'hero-scientist': { file: '../story/scientist-portrait.png', x: 0, y: 0, w: 100, h: 160 },
  'hero-brawler': { file: '../story/brawler-portrait.png', x: 0, y: 0, w: 144, h: 160 },
  'lord-player-shadow': { file: 'characters/lord/lord-player-shadow.png', x: 0, y: 0, w: 80, h: 20 },
};
export type Sprite = keyof typeof SPRITES;
export type TroopSprite = `${Team}-${Troop}`;
export type CartPart = Extract<Sprite, `cart-${Team}-${string}`>;
// These PSD bounds are used only for depth sorting; they are not renderable textures.
export const CART_BOUNDS = manifest.cartBounds;
export const CART_LAYERS = manifest.cartLayers as Readonly<Record<Team, readonly { sprite: CartPart; drops: boolean }[]>>;
export const CART_DROP_PARTS = {
  ally: CART_LAYERS.ally.filter(layer => layer.drops).map(layer => layer.sprite),
  enemy: CART_LAYERS.enemy.filter(layer => layer.drops).map(layer => layer.sprite),
} satisfies Record<Team, readonly CartPart[]>;
export const STANDARD_HERO_NAMES = {
  'hero-liu-bei': '刘备', 'hero-cao-cao': '曹操', 'hero-guan-yu': '关羽',
  'hero-zhang-fei': '张飞', 'hero-zhuge-liang': '诸葛亮', 'hero-lu-bu': '吕布',
  'hero-diao-chan': '貂蝉', 'hero-sima-yi': '司马懿', 'hero-zhou-yu': '周瑜',
} satisfies Partial<Record<Sprite, string>>;
export const HERO_NAMES = { ...STANDARD_HERO_NAMES, 'hero-scientist': '科学怪人', 'hero-brawler': '狂拳怪人' } as const;
export type HeroSprite = keyof typeof HERO_NAMES;

// Both carts use the same portrait and shadow, distinct from summonable heroes.
const LORD_ART = { sprite: 'lord-player', shadow: 'lord-player-shadow' } as const;
const LORD_REFERENCE_HEIGHT = 149;
const ENEMY_LORD_SCALE = .765;
// Keep the old 201 px reference for the shadow, independent of new portrait exports.
const LORD_SHADOW_SCALE = LORD_REFERENCE_HEIGHT / 201 * 1.3;
export const LORDS = {
  ally: { ...LORD_ART, x: 360, y: 1321, renderYOffset: -5, height: 115, shadowScale: LORD_SHADOW_SCALE },
  enemy: { ...LORD_ART, x: 358, y: 160, renderYOffset: 0, height: 100, shadowScale: LORD_SHADOW_SCALE * ENEMY_LORD_SCALE },
} as const satisfies Record<Team, { sprite: Sprite; shadow: Sprite; shadowScale: number; x: number; y: number; renderYOffset: number; height: number }>;
