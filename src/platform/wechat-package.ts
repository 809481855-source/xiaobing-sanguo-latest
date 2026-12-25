import variants from './wechat-image-variants.json' with { type: 'json' };
import { BATTLE_BACKGROUNDS } from '../battle/background-catalog.ts';

export const BATTLE_PACKAGE = 'battle-assets';
export const BACKGROUND_PACKAGES = BATTLE_BACKGROUNDS.map(({ id }) => `terrain-${id}` as const);
export const STORY_PACKAGE = 'story-assets';
export const WECHAT_ASSET_PACKAGES = [BATTLE_PACKAGE, ...BACKGROUND_PACKAGES, STORY_PACKAGE] as const;
const backgroundPackages = new Map<string, string>(BATTLE_BACKGROUNDS.map(({ path }, i) => [path, BACKGROUND_PACKAGES[i]]));

export const wechatAssetPackage = (source: string) => source.startsWith('assets/story/') ? STORY_PACKAGE : backgroundPackages.get(source) ??
  (source.startsWith('assets/battle/') || source === 'assets/login/login-psd.jpg' || source === 'assets/login/mode-background.png' ? BATTLE_PACKAGE : undefined);
export const wechatAssetPath = (source: string) => {
  const name = wechatAssetPackage(source);
  // Variant paths use a real WebP extension; logical game paths remain unchanged.
  const stored = Object.prototype.hasOwnProperty.call(variants, source) ? source.replace(/\.png$/, '.webp') : source;
  return name ? `${name}/${stored}` : stored;
};
