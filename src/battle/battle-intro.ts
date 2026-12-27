import { BATTLE_START_SHADE, CART_LAYERS, DESIGN, HUD_SPRITES, LORD_PORTRAITS, LORD_SCALE_BASE, LORDS, SPRITES } from './catalog.ts';
import type { HudSprite, Sprite, Team } from './catalog.ts';
import type { Art } from './art.ts';
import type { battleLayout, Rect, Viewport } from './layout.ts';
import { CART_BODY_PART, cartBodyBounce, cartPartBounce } from './combat/cart-motion.ts';
import { drawTerrain } from './terrain.ts';

const CART_READY = 1;
const CART_KEYFRAME_END = 2;
const LORD_READY = CART_READY + .56;
const BANNER_START = LORD_READY + 1;
export const BATTLE_INTRO = { cartReady: CART_READY, lordReady: LORD_READY, bannerStart: BANNER_START, end: BANNER_START + 1.08 } as const;

const clamp = (p: number) => Math.max(0, Math.min(1, p));
const easeOut = (p: number) => 1 - (1 - clamp(p)) ** 3;
const easeIn = (p: number) => clamp(p) ** 2;
type Drop = { begins: number; lands: number; settles: number; height: number; drift: number; angle: number; hop: number };
// The settled position is also the zero point of the motion carried into combat.
export function introCartMotionTime(elapsed: number) {
  return Math.max(0, elapsed - CART_READY);
}

function planCart(team: Team) {
  const parts = CART_LAYERS[team].filter(({ sprite }) => !sprite.endsWith('-shadow'));
  const base = CART_BODY_PART[team];
  const rest = parts.filter(({ sprite }) => sprite !== base);
  const direction = team === 'ally' ? -1 : 1;
  const delay = team === 'ally' ? 0 : .06;
  const baseDrop: Drop = { begins: delay, lands: .47 + delay, settles: .69 + delay, height: 285, drift: 7 * direction, angle: 0, hop: 7 };
  const bySprite = new Map<Sprite, Drop>([[base, baseDrop]]);
  rest.forEach(({ sprite }, i) => {
    const lands = .70 + delay + (CART_KEYFRAME_END - .13 - .70 - delay) * i / Math.max(1, rest.length - 1);
    const sign = (i % 2 === 0 ? 1 : -1) * direction;
    bySprite.set(sprite, { begins: lands - (.40 + i % 3 * .045), lands, settles: Math.min(CART_KEYFRAME_END, lands + .13),
      height: 205 + i % 4 * 43, drift: sign * (7 + i % 3 * 5), angle: sign * (.055 + i % 4 * .026), hop: 5 });
  });
  return { baseDrop, drops: parts.map(({ sprite }) => ({ sprite, drop: bySprite.get(sprite)! })) };
}

const CART_PLANS = { ally: planCart('ally'), enemy: planCart('enemy') };
const LORD_DROPS: Record<Team, Drop> = {
  ally: { begins: CART_READY, lands: CART_READY + .39, settles: LORD_READY, height: 250, drift: -9, angle: -.08, hop: 7 },
  enemy: { begins: CART_READY + .025, lands: CART_READY + .42, settles: LORD_READY, height: 245, drift: 9, angle: .08, hop: 6 },
};

function dropPose(drop: Drop, time: number) {
  if (time < drop.begins) return;
  if (time < drop.lands) {
    const p = (time - drop.begins) / (drop.lands - drop.begins);
    return { x: drop.drift * (1 - p), y: -drop.height * (1 - easeIn(p)), rotation: drop.angle * (1 - p),
      alpha: easeOut((time - drop.begins) / .085) };
  }
  return { x: 0, y: time >= drop.settles ? 0 : -Math.sin(Math.PI * (time - drop.lands) / (drop.settles - drop.lands)) * drop.hop,
    rotation: 0, alpha: 1 };
}

function paintDrop(ctx: CanvasRenderingContext2D, image: CanvasImageSource | undefined, rect: Rect, drop: Drop, time: number) {
  if (!image) return;
  const pose = dropPose(drop, time);
  if (!pose || pose.alpha <= 0) return;
  if (pose.rotation === 0 && pose.alpha === 1) {
    ctx.drawImage(image, rect.x + pose.x, rect.y + pose.y, rect.w, rect.h);
    return;
  }
  ctx.save();
  ctx.globalAlpha = pose.alpha;
  ctx.translate(rect.x + rect.w / 2 + pose.x, rect.y + rect.h / 2 + pose.y);
  ctx.rotate(pose.rotation);
  ctx.drawImage(image, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
  ctx.restore();
}

function landingDust(ctx: CanvasRenderingContext2D, x: number, y: number, age: number, scale: number) {
  if (age < 0 || age >= .23) return;
  const grow = easeOut(age / .23);
  ctx.save();
  ctx.fillStyle = '#f8d8ae';
  ctx.globalAlpha = (1 - grow) * .68;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1, spread = (20 + i * 5) * grow * scale;
    const cx = x + side * spread, cy = y - (2 + i % 3 * 4) * grow * scale;
    const r = (3.5 + grow * 4 + i % 3) * scale;
    ctx.moveTo(cx + r, cy); ctx.ellipse(cx, cy, r, r * .56, 0, 0, Math.PI * 2);
  }
  ctx.fill(); ctx.restore();
}

function cartEntrance(ctx: CanvasRenderingContext2D, art: Art, team: Team, time: number) {
  // Retime only the assembly keyframes; the lord still uses the main entrance clock.
  const cartTime = time * CART_KEYFRAME_END / CART_READY;
  const { baseDrop, drops } = CART_PLANS[team];
  const shade = `cart-${team}-shadow` as const;
  const frame = SPRITES[shade], image = art[shade];
  if (image && cartTime > baseDrop.begins) {
    ctx.save(); ctx.globalAlpha = easeOut((cartTime - baseDrop.begins) / (baseDrop.lands - baseDrop.begins));
    ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h); ctx.restore();
  }
  const motionTime = introCartMotionTime(time);
  const vibration = cartBodyBounce(motionTime);
  if (time >= CART_READY) {
    for (const [index, { sprite }] of CART_LAYERS[team].entries()) {
      const part = art[sprite];
      if (!part || sprite === shade) continue;
      const r = SPRITES[sprite];
      ctx.drawImage(part, r.x, r.y + cartPartBounce(team, sprite, index, motionTime, vibration), r.w, r.h);
    }
  } else {
    // Paint installed parts in the original PSD order, then flying parts in front.
    for (const { sprite, drop } of drops) if (cartTime >= drop.lands) paintDrop(ctx, art[sprite], SPRITES[sprite], drop, cartTime);
    for (const { sprite, drop } of drops) if (cartTime < drop.lands) paintDrop(ctx, art[sprite], SPRITES[sprite], drop, cartTime);
  }
  const base = SPRITES[CART_BODY_PART[team]];
  landingDust(ctx, base.x + base.w / 2, base.y + base.h - 2, cartTime - baseDrop.lands, 1.15);

  const lord = LORDS[team], drop = LORD_DROPS[team];
  if (time < drop.begins) return;
  const footY = lord.y + lord.renderYOffset + vibration;
  const shadow = art[lord.shadow];
  if (shadow) {
    const w = SPRITES[lord.shadow].w * lord.shadowScale, h = SPRITES[lord.shadow].h * lord.shadowScale;
    ctx.save(); ctx.globalAlpha = easeIn((time - drop.begins) / (drop.lands - drop.begins));
    ctx.drawImage(shadow, lord.x - w / 2, footY - h / 2, w, h); ctx.restore();
  }
  const portrait = LORD_PORTRAITS[lord.sprite], scale = lord.height / LORD_SCALE_BASE;
  paintDrop(ctx, art[lord.sprite], { x: lord.x - portrait.footX * scale, y: footY - portrait.footY * scale, w: portrait.w * scale, h: portrait.h * scale }, drop, time);
  landingDust(ctx, lord.x, footY + 1, time - drop.lands, .58);
}

function drawStartBanner(ctx: CanvasRenderingContext2D, art: Art, layout: ReturnType<typeof battleLayout>, view: Viewport, age: number) {
  if (age <= 0 || age >= BATTLE_INTRO.end - BANNER_START) return;
  const exit = clamp((age - .81) / .27);
  const alpha = (1 - easeIn(exit));
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.globalAlpha = BATTLE_START_SHADE * easeOut(age / .17) * alpha;
  ctx.fillRect(0, 0, view.width, view.height);
  ctx.beginPath(); ctx.rect(layout.field.x, layout.field.y, layout.field.w, layout.field.h); ctx.clip();
  ctx.translate(layout.field.x, layout.field.y); ctx.scale(layout.scale, layout.scale);
  const pivotY = DESIGN.height / 2;
  const paint = (key: HudSprite, entry: number, dx: number, scale: number, angle = 0) => {
    const image = art.hud?.[key];
    if (!image || entry <= 0) return;
    const r = HUD_SPRITES[key], x = r.x + r.w / 2 + dx, y = r.y + r.h / 2 - exit * 27;
    const w = r.w * scale, h = r.h * scale;
    ctx.globalAlpha = alpha * clamp(entry * 1.6);
    if (angle === 0) {
      ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
    } else {
      // The icon is the only layer that needs a per-sprite transform while it spins in.
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.drawImage(image, -w / 2, -h / 2, w, h); ctx.restore();
    }
  };
  const base = easeOut(age / .23), icon = easeOut((age - .06) / .27), title = easeOut((age - .10) / .29);
  const spring = (p: number) => 1 + Math.sin(p * Math.PI) * .13;
  paint('battle-start-base', base, -330 * (1 - base), (.90 + .10 * base) * spring(base));
  paint('battle-start-icon', icon, -95 * (1 - icon), (.72 + .28 * icon) * spring(icon), -.24 * (1 - icon));
  paint('battle-start-title', title, 120 * (1 - title), (.78 + .22 * title) * spring(title));
  if (!art.hud?.['battle-start-title'] && title > 0) {
    ctx.globalAlpha = alpha * title;
    ctx.fillStyle = '#fff5dc'; ctx.font = 'bold 62px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('开始战斗', DESIGN.width / 2, pivotY);
  }
  ctx.restore();
}

/** This painter owns no combat state: both modes start only when the visual timeline ends. */
export function drawBattleIntro(ctx: CanvasRenderingContext2D, art: Art, layout: ReturnType<typeof battleLayout>, view: Viewport, enemyPresent: boolean, time: number) {
  drawTerrain(ctx, art.terrain, view);
  ctx.save(); ctx.translate(layout.field.x, layout.field.y); ctx.scale(layout.scale, layout.scale);
  if (enemyPresent) cartEntrance(ctx, art, 'enemy', time);
  cartEntrance(ctx, art, 'ally', time);
  ctx.restore();
  drawStartBanner(ctx, art, layout, view, time - BANNER_START);
}
