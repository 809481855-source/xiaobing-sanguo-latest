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
// Directional lord exports use a shared canvas; footX is measured on that canvas.
const lordFrame = (name: string, footX: number) => ({ file: `characters/lord/${name}.png`, x: 0, y: 0, w: 200, h: 202, footX });
export const LORD_PORTRAITS = {
  'lord-player': lordFrame('lord-player', 100),
  'lord-player-north': lordFrame('lord-player-north', 100),
  'lord-player-north-east': lordFrame('lord-player-north-east', 101),
  'lord-player-north-west': lordFrame('lord-player-north-west', 98),
  'lord-player-east': lordFrame('lord-player-east', 103),
  'lord-player-east-aim': lordFrame('lord-player-east-aim', 109),
  'lord-player-west': lordFrame('lord-player-west', 98),
  'lord-player-south-east': lordFrame('lord-player-south-east', 105),
  'lord-player-south-west': lordFrame('lord-player-south-west', 95),
};
export type LordPortrait = keyof typeof LORD_PORTRAITS;
export const HERO_DIRECTION_FRAMES = guanYuAngles.frames;
export type HeroDirectionSprite = keyof typeof HERO_DIRECTION_FRAMES;
export const SPRITES = {
  ...manifest.sprites,
  ...LORD_PORTRAITS,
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
