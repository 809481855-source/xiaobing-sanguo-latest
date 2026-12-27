import { trailingTroopHp } from './combat/damage.ts';
import { drawDemonLubu, drawDemonLubuEffects, drawDemonLubuEntrance, drawDemonLubuHorse, drawDemonLubuImpact } from './demon-lubu-fx.ts';
import { heroUltimateReady } from './combat/hero-ultimate.ts';
import { drawAirdropBalloon } from './challenge-airdrop-fx.ts';
import { airbornePose, airborneProjectile } from './airborne-presentation.ts';
import type { AirbornePose } from './airborne-presentation.ts';
import { NEW_RECRUITS, newRecruitFrame, recruitVisualScale } from './new-recruits.ts';
import { CART_BOUNDS, CART_LAYERS, DESIGN, GENERAL_SLOTS, HERO_NAMES, LORD_ATTACK_ATLAS, LORD_ATTACK_CELL, LORD_SCALE_BASE, LORD_PORTRAITS, HUD_SPRITES, LORDS, SPRITES, TEAMS } from './art.ts';
import type { Art, HeroSprite, Sprite, Team } from './art.ts';
import { ARRIVAL_TIME, CART_DEBRIS_TIME, ELITE_RECRUIT, FALL_TIME, MUZZLE_FLASH_TIME, STRIKE_TIME } from './combat/config.ts';
import { cartBodyBounce, cartPartBounce } from './combat/cart-motion.ts';
import type { Cart, Impact } from './combat/model.ts';
import type { battleLayout, Point, Rect, Viewport } from './layout.ts';
import { collectCoinDraws } from './coin-fx.ts';
import { CoinCaptions } from './coin-captions.ts';
import type { FieldState } from './combat/presentation.ts';
import type { Soldier } from './combat/model.ts';
import { drawGeneralHealth, drawTroopHealth, GENERAL_BAR, layoutDamagePopups, TROOP_HEALTH_BAR_WIDTH } from './battle-ui.ts';
import type { DamagePopupAnchor } from './battle-ui.ts';
import { drawOrderGround, drawOrderImpact } from './order-fx.ts';
import { PROJECTILE_FADE_TIME } from './combat/attack-style.ts';
import { drawAttackCharge, drawCommandFx, drawImpactFx, drawProjectile, drawSwing } from './attack-fx.ts';
import { barrelRecoil, drawCannonMuzzle, drawShellGround, drawShellImpact } from './cannon-fx.ts';
import { drawLordHeal } from './lord-skill-fx.ts';
import { battleShake } from './camera-shake.ts';
import { drawHeroRangePreview } from './hero-range-preview.ts';
import { ATTACK_DIRECTIONS } from './directional-actor.ts';
import { drawGuanUltimateBody, drawGuanUltimateSpin } from './guan-yu-ultimate-fx.ts';
import { drawSkillGround, isSkillImpact, skillHitPose } from './skill-impact-fx.ts';
import { drawTerrain } from './terrain.ts';
import { caoWaveVisible, caoWindupColumn, caoUltimateMaskAlpha, drawCaoCharge, drawCaoContact, drawCaoWave } from './cao-ultimate-fx.ts';
import { drawZhouAim, drawZhouStrike } from './zhou-ultimate-fx.ts';
import { ZHOU_ULTIMATE } from './combat/zhou-yu-ultimate.ts';
import { drawZhugeUltimate, zhugeUltimatePose } from './zhuge-ultimate-fx.ts';
import { CAO_ULTIMATE } from './combat/cao-cao-ultimate.ts';
import { drawAtlasCell } from './trimmed-atlas.ts';
import { bossCoinGoldFlash } from './boss-coin-shower.ts';
import type { GoldHitStamp } from './hit-stamp.ts';
import { drawHitStamp } from './hit-stamp.ts';
import { readyFlashAge, readyFlashPose } from './ready-aura-fx.ts';
import { drawCachedLayer } from './static-canvas-layer.ts';
import { troopVisualFacing } from './combat/troop-presentation.ts';
import { troopPose } from './troop-animation.ts';
import { drawTroopShadow, drawTroopTeamMarker } from './troop-shadow.ts';
import { drawEliteEnemyAura } from './elite-enemy-fx.ts';
import { TROOP_ATTACK_CELL, TROOP_BODY_HEIGHT, TROOP_LEGACY_BODY, TROOP_RENDER_SCALE, troopBattleFrame, troopLegacyScale } from './troop-attack-atlas.ts';
import { drawBrawlerLanding, drawBrawlerPunchFx, drawBrawlerWarning } from './brawler-fx.ts';
import { brawlerDamageFlash, brawlerIdleScale } from './brawler-presentation.ts';
import { brawlerFistPoint } from './combat/brawler-fist.ts';
import { RESCUE_LANDING_TIME, SCIENTIST_RESCUE } from '../story/scientist-rescue.ts';
import { brawlerSlamPose } from '../story/brawler-slam.ts';
import { drawScientistRescue, lordRescueWeight } from './scientist-rescue-fx.ts';
import { brawlerCombatFrame, brawlerLeapFrame, brawlerRescueFrame, clipHeroGroundShadow, drawHeroPlaceholder, heroCombatFrame, scientistCrushFrame, scientistEntranceFrame, scientistFacingFrame, scientistFrame, scientistRescueFrame } from './hero-sprite.ts';
import type { HeroFrame } from './hero-sprite.ts';
import { GENERAL_SCALE, HERO_BODY_HEIGHT } from './hero-attack-atlas.ts';
import { heroWavePose } from './hero-cast-fx.ts';
import { interpolateGuanYuFlight } from './guan-yu-normal-fx.ts';
import { drawHeroSkillCue } from './hero-skill-fx.ts';
import { drawHeroSummon, drawHeroUpgradeGround, drawHeroUpgradeSweep, heroSlotSweepAt, heroSummonAlpha, HERO_UPGRADE_GROUND_TIME } from './hero-summon-fx.ts';
import { drawSlotUnlockGround } from './slot-unlock-fx.ts';
import { detailForImpacts } from './impact-detail.ts';
import { drawScientistBlink, drawScientistHit, drawScientistMuzzle, scientistBlinkPose, scientistBossBodyAlpha } from './scientist-blink-fx.ts';
import { drawScientistRift, drawScientistRiftHit } from './scientist-rift-fx.ts';
import { drawScientistCrush, drawScientistCrushCharge } from './scientist-crush-fx.ts';
import type { ScientistPose } from './scientist-blink-fx.ts';
import { lordAttackFrame, lordInCombat, lordPose, lordRestSprite } from './lord-pose.ts';

const GENERAL_BAR_GAP = 6;
const HERO_NAME_FOOT_OFFSET = 16;
const TEAM_COLOR: Record<Team, string> = { ally: '#81993e', enemy: '#b34738' };
const TEAM_LIGHT: Record<Team, string> = { ally: '#e7efad', enemy: '#ffd2aa' };
const HIT_FLASH_TIME = .2;
const MAX_TROOP_FLASHES = 6;
const MAX_DETAILED_WAVES_PER_TEAM = 4;
const CART_FLASH_PART: Record<Team, Sprite> = { ally: 'cart-ally-chassis', enemy: 'cart-enemy-chassis' };
const BARREL_INDEX: Partial<Record<Sprite, number>> = {
  'cart-ally-left-cannon': 0, 'cart-ally-right-cannon': 1,
  'cart-enemy-left-cannon': 0, 'cart-enemy-gear': 1,
};
/** Small shape + colour indicator next to the unchanged hero name, not a skill effect. */
export function drawHeroTeamMarker(ctx: CanvasRenderingContext2D, team: Team, x: number, y: number) {
  ctx.save();
  ctx.beginPath();
  if (team === 'ally') ctx.arc(x, y, 4, 0, Math.PI * 2);
  else { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath(); }
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#231813';
  ctx.fillStyle = team === 'ally' ? '#8ee8ff' : '#ff9575';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
const FACE: Record<Team, Record<Soldier['troop'], [number, number]>> = {
  ally: { cavalry: [.51, .38], archer: [.56, .45], lancer: [.52, .46], guard: [.53, .45] },
  enemy: { cavalry: [.55, .38], archer: [.55, .45], lancer: [.56, .46], guard: [.54, .45] },
};

function drawCartDebris(ctx: CanvasRenderingContext2D, art: Art, cart: Cart, time: number, airborne: boolean) {
  for (const [index, part] of cart.debris.entries()) {
    const age = time - part.at;
    if ((age < CART_DEBRIS_TIME) !== airborne) continue;
    const image = art[part.sprite];
    if (!image) continue;
    const r = SPRITES[part.sprite];
    const p = Math.min(1, age / CART_DEBRIS_TIME);
    const travel = 1 - (1 - p) ** 2;
    const x = r.x + r.w / 2, y = r.y + r.h / 2;
    const dir = Math.abs(x - cart.x) < 26 ? (index % 2 ? 1 : -1) : Math.sign(x - cart.x);
    const landX = Math.max(58, Math.min(DESIGN.width - 58, cart.x + dir * (145 + index % 3 * 20)));
    const landY = cart.y + (cart.team === 'ally' ? 1 : -1) * (25 + index % 3 * 18);
    const groundX = x + (landX - x) * travel;
    const groundY = y + (landY - y) * travel;
    const scale = 1 - .15 * travel;
    const lift = 4 * p * (1 - p) * (37 + index % 3 * 10);
    ctx.save();
    ctx.fillStyle = `rgba(65, 40, 24, ${.26 * travel})`;
    ctx.beginPath();
    ctx.ellipse(groundX, groundY + r.h * scale * .18, r.w * scale * .39, Math.min(8, r.h * scale * .12), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1 - .18 * travel;
    ctx.translate(groundX, groundY - lift);
    ctx.rotate(dir * (1.05 + index % 3 * .35) * travel);
    ctx.drawImage(image, -r.w * scale / 2, -r.h * scale / 2, r.w * scale, r.h * scale);
    ctx.restore();
  }
}

function slotBounds(rects: readonly Rect[]) {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
}

const slotRow = (team: Team) => {
  const slots = GENERAL_SLOTS.filter(slot => slot.team === team);
  const rects = slots.map(slot => slot.rect);
  const pieces: Rect[] = [];
  for (const rect of [...rects].sort((a, b) => a.x - b.x)) {
    const last = pieces[pieces.length - 1];
    if (last && last.x + last.w + 4 >= rect.x) pieces[pieces.length - 1] = slotBounds([last, rect]);
    else pieces.push(rect);
  }
  return { slots, bounds: slotBounds(rects), pieces };
};
const SLOT_ROWS = { ally: slotRow('ally'), enemy: slotRow('enemy') };

function drawSlot(ctx: CanvasRenderingContext2D, art: Art, slot: typeof GENERAL_SLOTS[number], label: string | undefined) {
  const { x, y, rect } = slot;
  ctx.save();
  const image = art.hud?.['hero-slot'];
  if (image) ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
  if (label) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = 'bold 23px sans-serif';
    ctx.fillStyle = '#ffe3bf';
    ctx.fillText(label, x, y + 1);
  }
  ctx.restore();
}

export function drawField(ctx: CanvasRenderingContext2D, art: Art, state: FieldState, layout: ReturnType<typeof battleLayout>, view: Viewport, animationTime = state.elapsed,
  composeHud?: (drawCartPopups: () => void) => void) {
  const { carts, impacts, shellMisses } = state.combat;
  const { compactEffects } = state;
  const present = TEAMS.flatMap(team => {
    const cart = carts[team];
    return cart ? [{ team, cart }] : [];
  });
  const debrisTime = state.debrisTime;
  const shake = battleShake(state.combat, debrisTime);
  drawTerrain(ctx, art.terrain, view, shake.x, shake.y);
  ctx.save();
  ctx.translate(layout.field.x + shake.x, layout.field.y + shake.y);
  ctx.scale(layout.scale, layout.scale);
  drawHeroRangePreview(ctx, state);
  // Troops and their shadows remain in the ground layer; heroes, bosses and their skills share a higher depth-sorted layer.
  const heroActors: { y: number; draw: () => void }[] = [];
  const slam = state.combat.brawlerSlam;
  const landing = state.combat.brawlerLanding;
  const rescue = state.combat.bossRescue;
  const rescueAge = rescue ? debrisTime - rescue.at : 0;
  const dropTime = rescue?.airborneLift ? RESCUE_LANDING_TIME : 0;
  const cureAge = rescueAge - dropTime;
  let rescueSource: Point | undefined;
  if (slam && !slam.returning && !state.combat.result)
    heroActors.push({ y: slam.y - .02, draw: () => drawBrawlerWarning(ctx, slam, state.elapsed) });
  if (art.brawlerLanding) {
    const effects = state.combat.brawlerJumpEffects ?? (landing ? [landing] : []);
    const image = art.brawlerLanding;
    for (const effect of effects) heroActors.push({ y: effect.y - .01, draw: () => drawBrawlerLanding(ctx, image, effect, debrisTime) });
  }
  const sprite = (key: Sprite) => {
    const r = SPRITES[key];
    const image = art[key];
    if (image) ctx.drawImage(image, r.x, r.y, r.w, r.h);
  };
  const animatedHero = (key: HeroSprite, frame: HeroFrame, x: number, y: number, scale: number, team: Team, time: number,
    attack: number, windup: boolean, hit: boolean | GoldHitStamp, hitTilt?: number, readyAge?: number) => {
    const { w, h, footX, footY } = frame;
    if (!frame.image) {
      if (key === 'hero-scientist') {
        const size = (footY - frame.topY) * scale;
        drawHeroPlaceholder(ctx, x, y - size * .5, size);
      }
      return;
    }
    const direction = team === 'ally' ? -1 : 1;
    const idle = Math.sin(time * 3 + (team === 'ally' ? 0 : 1));
    const left = -footX * scale, top = -footY * scale;
    const planted = !windup && attack <= 0 && hitTilt === undefined;
    // Rotate around the feet and vary idle timing by slot. Recoil may move and
    // tilt the hero, but never change the body size or proportions, including fallback art.
    const lean = planted ? .032 * Math.sin(time * 2.4 + x * .018 + (team === 'ally' ? 0 : 1.1))
      : (frame.source ? 0 : direction * (idle * .018 + (windup ? -.045 : attack * .14))) + (hitTilt ?? 0);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lean);
    if (frame.legacy) clipHeroGroundShadow(ctx, key, left, top, scale);
    if (frame.source) drawAtlasCell(ctx, frame.image, frame.source.x, frame.source.y, w, h, left, top, w * scale, h * scale, hit);
    else {
      ctx.drawImage(frame.image, left, top, w * scale, h * scale);
      if (hit) drawHitStamp(ctx, frame.image, left, top, w * scale, h * scale, undefined, hit === true ? undefined : hit);
    }
    // Clip the gold overlay to the sprite; red hit feedback takes precedence.
    const gold = !hit && readyFlashPose(readyAge);
    if (gold && gold.opacity > 0) {
      ctx.save();
      if (gold.sweep !== undefined) {
        const bandHeight = h * scale * .24;
        const bandY = top + (1 - gold.sweep) * h * scale;
        ctx.beginPath(); ctx.rect(left, bandY - bandHeight / 2, w * scale, bandHeight); ctx.clip();
      }
      const tint = { tone: 'gold' as const, opacity: gold.opacity };
      if (frame.source) drawAtlasCell(ctx, frame.image, frame.source.x, frame.source.y, w, h, left, top, w * scale, h * scale, tint);
      else drawHitStamp(ctx, frame.image, left, top, w * scale, h * scale, undefined, tint);
      ctx.restore();
    }
    ctx.restore();
  };

  for (const { cart } of present) drawCartDebris(ctx, art, cart, debrisTime, false);
  const t = state.elapsed;
  const slamPose = slam && brawlerSlamPose(slam, t);
  const hitTime = state.debrisTime;
  const hitTargets = new Set<string>();
  let troopFlashes = 0;
  const preparing = state.phase === 'ready' || state.phase === 'arranging';
  const pulse = !preparing && state.combat.deploying ? 1 - t / state.combat.deploymentTime : 0;
  const units = state.combat.soldiers;
  const unitsById = new Map(units.map(unit => [unit.id, unit]));
  const caoArt = art.heroUltimates?.cao;
  const zhugeArt = art.heroUltimates?.zhuge;
  const zhouArt = art.heroUltimates?.zhou;
  const minWorld = layout.toWorld(-shake.x, -shake.y), maxWorld = layout.toWorld(view.width-shake.x, view.height-shake.y);
  const caoWaves = !caoArt || preparing || state.combat.result ? [] : (state.combat.caoWaves ?? []).filter(w => caoWaveVisible(w,t,minWorld,maxWorld));
  const caoFocus = new Set(caoWaves.map(w=>w.sourceHeroId));
  if(caoArt && !preparing && !state.combat.result) for (const u of units)
    if(u.hp && u.heroUltimate?.cast?.cao) caoFocus.add(u.id);
  const zhouStrikes = !zhouArt || preparing || state.combat.result ? [] : state.combat.zhouStrikes ?? [];
  const zhouFocus = new Set(zhouStrikes.map(w=>w.sourceHeroId));
  if(zhouArt && !preparing && !state.combat.result) for(const u of units) if(u.hp && u.heroUltimate?.cast?.zhou) zhouFocus.add(u.id);
  const foregroundActors: (()=>void)[] = [];
  const zhugeTopActors: (()=>void)[] = [];
  const zhugeFocus = zhugeArt && !preparing && !state.combat.result && units.some(u => u.hp && u.heroUltimate?.cast?.zhuge);
  const contactPoses = new Map<string, NonNullable<ReturnType<typeof skillHitPose>>>();
  const popupAnchors = new Map<string, DamagePopupAnchor>();
  // Reserve the visible Brawler body for both damage numbers and coin captions.
  const bossBodyObstacles: Rect[] = [];
  for (const { team, cart } of present) {
    const bar = layout[team];
    // Cart HUD bars have a centered nickname above them; use the bar's right half.
    popupAnchors.set(cart.id, layout.toWorld(bar.x + .75 * bar.w - shake.x, bar.y - shake.y));
  }
  type UnitOverlay = { depth: number; bar?: Point & { unit: Soldier }; popups: (() => void)[] };
  const unitOverlays = new Map<string, UnitOverlay>();
  const overlayFor = (id: string, depth: number) => {
    let overlay = unitOverlays.get(id);
    if (!overlay) { overlay = { depth, popups: [] }; unitOverlays.set(id, overlay); }
    return overlay;
  };
  const renderFootY = (unit: Soldier) => unit.entry
    ? layout.entryRenderY(unit.team, unit.y, unit.entry.startY, unit.entry.mergeY) : unit.y;
  const heroNames: { hero: HeroSprite; team: Team; x: number; y: number }[] = [];
  const slotSweeps = new Map<string, { slot: typeof GENERAL_SLOTS[number] } & NonNullable<ReturnType<typeof heroSlotSweepAt>>>();
  const top = layout.toWorld(0, -shake.y).y, bottom = layout.toWorld(0, view.height - shake.y).y;
  const drawBoss = (frame: HeroFrame, x: number, footY: number, alpha = 1, hit: boolean | GoldHitStamp = false, stepLift = 0,
    pose?: ScientistPose, unit?: Soldier) => {
    const opacity = alpha * scientistBossBodyAlpha(unit, pose?.alpha ?? 1);
    if (opacity <= 0) return;
    ctx.globalAlpha = opacity * .30;
    ctx.fillStyle = '#241a2a';
    ctx.beginPath(); ctx.ellipse(x, footY + 2, 31, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = opacity;
    const body = { x: x + (pose?.dx ?? 0), y: footY - stepLift + (pose?.dy ?? 0) };
    const scale = 2 * GENERAL_SCALE * frame.scale * (pose?.scale ?? 1);
    animatedHero('hero-scientist', frame, body.x, body.y, scale, 'enemy', t, 0, false, hit, pose?.tilt ?? (unit?.scientistCrush || unit?.riftChanneling ? 0 : undefined));
    ctx.globalAlpha = 1;
    if (unit && pose && art.scientistBlink) drawScientistMuzzle(ctx, art.scientistBlink, unit, frame, body, scale, pose.tilt, t);
    if (unit?.hp && unit.scientistCrush && art.scientistCrush)
      drawScientistCrushCharge(ctx, art.scientistCrush, unit.scientistCrush, t, !!scientistCrushFrame(art, unit.storyBossForm ?? 1, unit, t));
  };
  const drawBrawlerShadow = (x: number, y: number, lift: number) => {
    ctx.save();
    ctx.globalAlpha = .30 * (1 - .56 * Math.min(1, lift / 224));
    ctx.fillStyle = '#241a2a';
    ctx.beginPath(); ctx.ellipse(x, y + 2, 42, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  const drawBrawlerBoss = (frame: HeroFrame, x: number, footY: number, lift: number, hit: boolean | GoldHitStamp = false, idle = false) => {
    ctx.save();
    if (idle) { const scale = brawlerIdleScale(t); ctx.translate(x, footY - lift); ctx.scale(scale.x, scale.y); ctx.translate(-x, -(footY - lift)); }
    animatedHero('hero-brawler', frame, x, footY - lift, 2 * GENERAL_SCALE * frame.scale, 'enemy', t, 0, false, hit, 0);
    ctx.restore();
  };
  const drawUnit = (unit: Soldier, footY: number, bodyScale: number, air?: AirbornePose) => {
    if (unit.id === state.combat.demonLubuBossId) {
      if (rescue || !unit.hp) return;
      drawDemonLubu(ctx, art, state.combat.demonLubuSkills, unit.x, footY, t);
      bossBodyObstacles.push({ x: unit.x - 85, y: footY - 180, w: 170, h: 190 });
      popupAnchors.set(unit.id, { x: unit.x, y: footY - 190 });
      return;
    }
    if (unit.storyBossForm && unit.hero === 'hero-brawler') {
      if (rescue || !unit.hp) return;
      const frame = (slamPose && brawlerLeapFrame(art, slamPose.cel)) || brawlerCombatFrame(art, unit, t, slam);
      const lift = slamPose?.lift ?? 0;
      if (frame) drawBrawlerBoss(frame, unit.x, footY, lift,
        bossCoinGoldFlash(state.combat.bossHitCoins, unit.id, hitTime) ?? brawlerDamageFlash(impacts, unit.id, hitTime) ?? false,
        !slam && unit.swingAt === undefined && t >= unit.strikeUntil);
      const bodyHeight = 2 * GENERAL_SCALE * HERO_BODY_HEIGHT;
      bossBodyObstacles.push({ x: unit.x - 85, y: footY - lift - bodyHeight - 12, w: 170, h: bodyHeight + 20 });
      popupAnchors.set(unit.id, { x: unit.x, y: footY - lift - bodyHeight - 12 });
      return;
    }
    if (unit.storyBossForm) {
      if (rescue) return;
      const boss = unit.riftChanneling ? scientistFacingFrame(art, 2, 'south')
        : (unit.hp ? scientistCrushFrame(art, unit.storyBossForm, unit, t) : undefined) ?? scientistFrame(art, unit.storyBossForm, unit, t);
      if (boss) {
        const remaining = unit.fallAt === undefined ? 1 : Math.max(0, 1 - (hitTime - unit.fallAt) / .5);
        if (!remaining) return;
        const cast = unit.hp ? unit.scientistCast : undefined;
        const pose = cast ? scientistBlinkPose(cast, t) : undefined;
        drawBoss(boss, unit.x, footY, remaining,
          bossCoinGoldFlash(state.combat.bossHitCoins, unit.id, hitTime) ?? hitTargets.has(unit.id), 0, pose, unit);
        popupAnchors.set(unit.id, { x: unit.x, y: footY - 47 });
        return;
      }
    }
    const troopKey = `${unit.team}-${unit.troop}` as const;
    const hero = unit.hero;
    const inBattle = !preparing && !state.combat.result;
    const caoCast = hero==='hero-cao-cao' ? unit.heroUltimate?.cast : undefined;
    const caoReleased = caoFocus.has(unit.id) && caoWaves.find(w=>w.sourceHeroId===unit.id && t-w.startedAt<CAO_ULTIMATE.recovery);
    const zhouCast = zhouFocus.has(unit.id) ? unit.heroUltimate?.cast : undefined;
    const zhouRelease = zhouStrikes.find(w=>w.sourceHeroId===unit.id && t-w.impactAt<ZHOU_ULTIMATE.recovery);
    const guanCast = hero === 'hero-guan-yu' && unit.hp ? unit.heroUltimate?.cast : undefined;
    const guanSpin = guanCast?.guan;
    const guanSpinning = !!guanSpin && t >= guanSpin.startedAt;
    const spinFacing = ATTACK_DIRECTIONS[Math.floor(Math.max(0, t - (guanSpin?.startedAt ?? t)) * 24) % ATTACK_DIRECTIONS.length];
    // Lock aim in the forward sword pose; the normal charge cel retracts the sword in some directions.
    const authoredPose = guanSpinning ? { facing: spinFacing, column: 0 }
      : zhouCast?.zhou ? { facing:zhouCast.zhou.facing,column:2 }
      : zhouRelease ? { facing:zhouRelease.facing,column:t<zhouRelease.impactAt?2:3 }
      : caoCast?.cao ? { facing:caoCast.cao.facing, column:caoWindupColumn(t-caoCast.startedAt) }
      : caoReleased ? { facing:caoReleased.facing, column:t-caoReleased.startedAt<CAO_ULTIMATE.muzzleTime ? 2 : 3 } : undefined;
    const frame = hero ? heroCombatFrame(art, hero, unit, t, inBattle, authoredPose) : undefined;
    const newFrame = !hero ? newRecruitFrame(art, unit, t) : undefined;
    const troopFrame = newFrame ?? (!hero && !art.newRecruits && inBattle ? troopBattleFrame(art, unit, t) : undefined);
    const spriteScale = frame ? GENERAL_SCALE * frame.scale : bodyScale * (troopFrame ? TROOP_RENDER_SCALE * (newFrame ? recruitVisualScale(newFrame.kind, unit.storyZombie, unit.storyBrawlerMinion, unit.storyDemonMinion) : 1) : troopLegacyScale(unit.troop));
    const heightAboveFeet = frame ? (frame.footY - frame.topY) * spriteScale
      : air && newFrame ? (newFrame.cell.footY - 16) * spriteScale : TROOP_BODY_HEIGHT * (troopFrame ? spriteScale : TROOP_RENDER_SCALE * bodyScale);
    if (hero && unit.entry && footY - heightAboveFeet - 3 > bottom) return;
    const arrival = unit.airdropLandedAt !== undefined || unit.enteredAt === undefined ? 0 : Math.max(0, 1 - (t - unit.enteredAt) / ARRIVAL_TIME);
    const sweep = slotSweeps.get(unit.id);
    const legacyArrival = sweep ? 0 : arrival;
    const healing = unit.healedAt !== undefined && unit.hp ? Math.max(0, 1 - (t - unit.healedAt) / .65) : 0;
    const fall = unit.fallAt === undefined ? 0 : (t - unit.fallAt) / FALL_TIME;
    // Keep the last real loss visible even after the fallen body is hidden.
    if (!unit.hp && !unit.storyBossForm && trailingTroopHp(unit, hitTime) > 0) {
      const barY = footY - heightAboveFeet - (hero ? GENERAL_BAR_GAP + GENERAL_BAR.base.h : 16);
      popupAnchors.set(unit.id, { x: unit.x, y: barY, barTeam: unit.team });
      overlayFor(unit.id, footY).bar = { unit, x: unit.x, y: barY };
    }
    if (unit.hero && (fall >= 1 || (!unit.hp && state.combat.result))) return;
    if (!unit.hero && !unit.hp && unit.fallAt === undefined) return;
    const motion = unit.hero ? undefined : troopPose(unit, t, hitTime);
    if (motion && motion.alpha <= 0) return;
    const recoil = Math.max(0, unit.strikeUntil - t) / STRIKE_TIME;
    const push = frame?.source ? 0 : unit.mode === 'windup' ? -3 : recoil * (unit.troop === 'archer' ? -3 : 8);
    const contact = contactPoses.get(unit.id);
    const x = unit.x + (troopFrame ? 0 : motion ? motion.dx * spriteScale : push * unit.aimX) + (contact?.dx ?? 0) + (air?.sway ?? 0);
    const y = footY + (troopFrame ? 0 : motion ? motion.dy * spriteScale : push * unit.aimY + fall * 9) + (contact?.dy ?? 0);
    const spriteY = air ? footY - air.lift + (contact?.dy ?? 0) : hero ? y : y + 4 - Math.max(pulse, arrival) * 9;
    drawAirdropBalloon(ctx, unit, x, spriteY, heightAboveFeet, t);
    if (unit.hp > 0 && hitTime < (unit.shieldUntil ?? 0)) {
      ctx.save();
      ctx.strokeStyle = '#398cbb'; ctx.fillStyle = 'rgba(96,189,255,.18)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(unit.x, footY, unit.radius + 8, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    if (legacyArrival || healing) {
      ctx.globalAlpha = .85 * Math.max(legacyArrival, healing);
      ctx.strokeStyle = healing ? '#f4ff9e' : TEAM_LIGHT[unit.team];
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(unit.x, unit.y, unit.radius + 12, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (healing) {
        ctx.fillStyle = '#efffb0';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('+', unit.x, unit.y - (unit.recruitedAt !== undefined ? 32 : 70) - (1 - healing) * 18);
      }
    }
    ctx.globalAlpha = 1;
    if (unit.hp && !state.combat.result) drawAttackCharge(ctx, unit, t, 'behind', { x, y: spriteY }, art.heroSkills);
    const alpha = (motion ? motion.alpha : 1 - fall) * (sweep ? (sweep.tone === 'summon' ? heroSummonAlpha(sweep.age) : 1)
      : 1 - .32 * Math.max(arrival, pulse));
    const hit = hitTargets.has(unit.id);
    const ultimate = unit.heroUltimate;
    const readyAge = hero ? readyFlashAge(unit, !!(unit.hp && inBattle && heroUltimateReady(ultimate, t)), t) : undefined;
    if (hero && frame) {
      if (sweep?.tone === 'upgrade') drawHeroUpgradeSweep(ctx, art, sweep.slot, sweep.age, 'back');
      const guanBody = art.heroUltimates?.guanBody;
      const guanSpinArt = art.heroUltimates?.guanSpin;
      const doctorPose = hero === 'hero-scientist' && unit.scientistCast ? scientistBlinkPose(unit.scientistCast, t) : undefined;
      const doctorFeet = { x: x + (doctorPose?.dx ?? 0), y: spriteY + (doctorPose?.dy ?? 0) };
      ctx.globalAlpha = alpha * (doctorPose?.alpha ?? 1);
      if (guanSpinning && guanSpin && guanSpinArt) {
        // Character and blade are baked together in the accepted animation:
        // draw once so their phases and front/back ordering cannot drift.
        drawGuanUltimateSpin(ctx, guanSpinArt, x, spriteY, t - guanSpin.startedAt, alpha, art.heroUltimates?.guanOuter);
      } else if (!guanSpinning && guanBody && guanCast?.guan) {
        drawGuanUltimateBody(ctx, guanBody, x, spriteY, 4, alpha);
      } else {
        animatedHero(hero, frame, doctorFeet.x, doctorFeet.y, spriteScale * (doctorPose?.scale ?? 1), unit.team, t, recoil,
          unit.mode === 'windup', hit && unit.team === 'ally', doctorPose?.tilt ?? (authoredPose ? undefined : contact?.tilt), readyAge);
      }
      if (doctorPose && art.scientistBlink) drawScientistMuzzle(ctx, art.scientistBlink, unit, frame, doctorFeet,
        spriteScale * doctorPose.scale, doctorPose.tilt, t);
      if (hero === 'hero-scientist' && unit.hp && unit.scientistCrush && art.scientistCrush)
        drawScientistCrushCharge(ctx, art.scientistCrush, unit.scientistCrush, t, !!scientistCrushFrame(art, 1, unit, t));
      if (sweep?.tone === 'summon') drawHeroSummon(ctx, art, sweep.slot, sweep.age);
      else if (sweep) {
        drawHeroUpgradeGround(ctx, art, sweep.slot, sweep.age, 'front');
        drawHeroUpgradeSweep(ctx, art, sweep.slot, sweep.age, 'front');
      }
      if (unit.hp && !state.combat.result) drawAttackCharge(ctx, unit, t, 'front', { x, y: spriteY }, art.heroSkills);
    } else if (motion) {
      const eliteArt = !art.newRecruits && !newFrame && state.eliteEnemyEffects && unit.team === 'enemy' && unit.elite ? art.eliteEnemies : undefined;
      const eliteAttack = troopFrame ? eliteArt?.[`attacks-${unit.troop}`] : undefined;
      const eliteMotion = !troopFrame ? eliteArt?.[`motion-${unit.troop}`] : undefined;
      const eliteBody = eliteAttack ?? eliteMotion;
      const atlas = art.newRecruits ? undefined : eliteMotion ?? art.troopMotion?.[troopKey];
      const image = art.newRecruits ? undefined : atlas ?? art[troopKey];
      const { w, h } = SPRITES[troopKey];
      const legacyFootY = TROOP_LEGACY_BODY[unit.troop].footY;
      ctx.globalAlpha = alpha;
      const tilt = (troopFrame ? 0 : motion.tilt) + (contact?.tilt ?? 0);
      const aura = eliteBody && eliteArt?.aura;
      // The eight-direction cel already faces the right way. Place unrotated cels in
      // battlefield coordinates instead of pushing another matrix for each soldier.
      const direct = troopFrame && !tilt && !aura;
      if (!direct) {
        ctx.save();
        ctx.translate(x, spriteY);
        ctx.rotate(tilt);
        if (!troopFrame) {
          const facing = !unit.entry && (unit.troopDisplay ? troopVisualFacing(unit, t).endsWith('west')
            : (unit.targetId || !unit.hp) && unit.aimX < -.06) ? -1 : 1;
          ctx.scale(facing * motion.sx * (1 + (contact?.squash ?? 0)), motion.sy * (1 - (contact?.squash ?? 0)));
        }
      }
      if (aura) {
        const age = t - (unit.recruitedAt ?? unit.enteredAt ?? 0);
        drawEliteEnemyAura(ctx, aura, w * troopLegacyScale(unit.troop) * bodyScale, heightAboveFeet, age);
      }
      const flash = hit && !eliteBody && troopFlashes < MAX_TROOP_FLASHES;
      if (flash) troopFlashes++;
      if (troopFrame) {
        const cell = newFrame?.cell ?? TROOP_ATTACK_CELL;
        drawAtlasCell(ctx, eliteAttack ?? troopFrame.image, troopFrame.sourceX, troopFrame.sourceY, cell.w, cell.h,
          (direct ? x : 0) - cell.footX * spriteScale, (direct ? spriteY : 0) - cell.footY * spriteScale,
          cell.w * spriteScale, cell.h * spriteScale, flash);
      } else if (image) {
        const left = -w * spriteScale / 2, top = -legacyFootY * spriteScale;
        if (atlas) ctx.drawImage(atlas, motion.frame * w, 0, w, h, left, top, w * spriteScale, h * spriteScale);
        else ctx.drawImage(image, left, top, w * spriteScale, h * spriteScale);
      }
      if (!troopFrame && motion.bowDraw > .05) {
        ctx.strokeStyle = '#fff1c6';
        ctx.lineWidth = 1.5 * spriteScale;
        ctx.beginPath();
        ctx.moveTo(w * .396 * spriteScale, (h * .33 - legacyFootY) * spriteScale);
        ctx.lineTo(w * (.29 - .22 * motion.bowDraw) * spriteScale, (h * .60 - legacyFootY) * spriteScale);
        ctx.lineTo(w * .323 * spriteScale, (h * .88 - legacyFootY) * spriteScale);
        ctx.stroke();
      }
      if (!troopFrame && image && flash) {
        drawHitStamp(ctx, image, -w * spriteScale / 2, -legacyFootY * spriteScale, w * spriteScale, h * spriteScale,
          atlas ? [motion.frame * w, 0, w, h] : undefined);
      }
      // The painted glint is part of the elite pose; generic hit eyes would cover it.
      if (hit && !eliteBody) {
        if (!troopFrame && unit.hp) {
          const [fx, fy] = FACE[unit.team][unit.troop];
          const faceX = (fx - .5) * w * spriteScale;
          const faceY = (fy * h - legacyFootY) * spriteScale;
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.ellipse(faceX - 9 * spriteScale, faceY, 4.5 * spriteScale, 6 * spriteScale, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(faceX + 9 * spriteScale, faceY, 4.5 * spriteScale, 6 * spriteScale, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#a72e36';
          ctx.beginPath(); ctx.ellipse(faceX, faceY + 12 * spriteScale, 5 * spriteScale, 4 * spriteScale, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ff7890';
          ctx.beginPath(); ctx.ellipse(faceX, faceY + 15 * spriteScale, 3.5 * spriteScale, 5 * spriteScale, 0, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (!direct) ctx.restore();
    }
    ctx.globalAlpha = 1;
    // Casting effects and the charge orb remain in front of the hero body.
    const energy = unit.heroUltimate;
    if (unit.hp && caoArt && caoCast?.cao && !state.combat.result) {
      drawCaoCharge(ctx,caoArt,{x,y:spriteY},caoCast.cao,(t-caoCast.startedAt)/CAO_ULTIMATE.charge);
    } else if (unit.hp && zhouArt && zhouCast?.zhou && !state.combat.result) {
      drawZhouAim(ctx,zhouArt,zhouCast.zhou,t-zhouCast.startedAt);
    } else if (unit.hp && energy && !state.combat.result) {
      const orb = art.heroUltimates?.charge;
      if (energy.cast && orb && !guanSpinning) {
        const frame = Math.floor((t - energy.cast.startedAt) * 12) % 16;
        ctx.drawImage(orb, frame % 4 * 128, Math.floor(frame / 4) * 128, 128, 128, x - 56, spriteY - 126, 112, 112);
      }
    }
    if (hero && unit.hp > 0 && inBattle) heroNames.push({ hero, team: unit.team, x, y: spriteY + HERO_NAME_FOOT_OFFSET });
    const showBar = !unit.storyBossForm && unit.hp > 0 && (hero || hitTime < (unit.healthBarUntil ?? 0));
    if (showBar) {
      const y = spriteY - heightAboveFeet * (troopFrame ? 1 : motion?.sy ?? 1) - (hero ? GENERAL_BAR_GAP + GENERAL_BAR.base.h : 16);
      popupAnchors.set(unit.id, { x, y, barTeam: unit.team });
      overlayFor(unit.id, footY).bar = { unit, x, y };
    }
  };
  for (const { team } of present) sprite(`cart-${team}-shadow`);
  for (const { team } of present) {
    const { slots, bounds, pieces } = SLOT_ROWS[team];
    const side = state.combat.progressions?.[team] ?? (team === 'ally' ? state.combat.progression : undefined);
    let lockedMask = 0, sweeping = false;
    for (const slot of slots) {
      if (side && !side.isSlotOpen(slot.number)) { lockedMask |= 1 << slot.number; continue; }
      if (preparing || state.combat.result) continue;
      const general = unitsById.get(slot.id);
      if (!general?.hp || !general.hero) continue;
      const sweep = heroSlotSweepAt(general, t, art);
      if (sweep) {
        slotSweeps.set(slot.id, { slot, ...sweep });
        if (sweep.tone === 'upgrade' && sweep.age < HERO_UPGRADE_GROUND_TIME) sweeping = true;
      }
    }
    const paint = (target: CanvasRenderingContext2D) => {
      for (const slot of slots) {
        const locked = (lockedMask & (1 << slot.number)) !== 0;
        if (locked) { target.save(); target.globalAlpha = .52; }
        drawSlot(target, art, slot, locked ? '未解锁' : preparing ? String(slot.number) : undefined);
        if (locked) target.restore();
        const sweep = sweeping ? slotSweeps.get(slot.id) : undefined;
        if (sweep?.tone === 'upgrade') drawHeroUpgradeGround(target, art, slot, sweep.age, 'back');
      }
    };
    if (sweeping || shake.x || shake.y || !drawCachedLayer(ctx, `slots-${team}`, bounds,
      [art.hud?.['hero-slot'], lockedMask, preparing], paint, pieces)) paint(ctx);
  }
  if (!preparing && !state.combat.result && state.combat.progression?.slotUnlocks?.length)
    drawSlotUnlockGround(ctx, art, state.combat.progression.slotUnlocks.filter(event =>
      (unitsById.get(`ally-general-${event.slotNumber}`)?.heroSummonedAt ?? -Infinity) < event.at), hitTime);
  const projectileAlpha = Math.max(0, 1 - (debrisTime - t) / PROJECTILE_FADE_TIME);
  const overlayProjectiles = [];
  const coinCaptions = new CoinCaptions();
  const approach = state.combat.bossApproach;
  const airActors: { y: number; draw: () => void }[] = [];
  const actors = [
    ...units.flatMap(unit => {
      const entry = unit.entry;
      const y = renderFootY(unit);
      const bodyScale = unit.elite ? ELITE_RECRUIT.scale : 1;
      const air = airbornePose(unit, t);
      const bodyHeight = air && unit.recruitKind ? NEW_RECRUITS[unit.recruitKind].foot[1] : TROOP_BODY_HEIGHT;
      const visibleHeight = bodyHeight * TROOP_RENDER_SCALE * bodyScale * recruitVisualScale(unit.recruitKind, unit.storyZombie, unit.storyBrawlerMinion, unit.storyDemonMinion) + (air?.lift ?? 0);
      if (entry && (y + 8 < top || (!unit.hero && y - visibleHeight - 3 > bottom))) return [];
      // Paint the fixed shadow on the ground before sorting or drawing the bodies.
      if (!unit.hero && !unit.storyBossForm) {
        drawTroopShadow(ctx, unit, y, hitTime);
        if (!unit.airborne) drawTroopTeamMarker(ctx, unit, unit.x, y);
      }
      if (unit.hp && unit.storyBossForm && unit.hero === 'hero-brawler') {
        drawBrawlerShadow(unit.x, y, slamPose?.lift ?? 0);
        if (slamPose && slamPose.lift > 0) {
          heroActors.push({ y, draw: () => drawUnit(unit, y, bodyScale) });
          return [];
        }
      }
      const cast = unit.hp ? unit.heroUltimate?.cast : undefined;
      if (zhugeArt && zhugeFocus && cast?.zhuge) {
        const aim=cast.zhuge;
        const age=t-cast.startedAt, pose=zhugeUltimatePose(aim,age);
        const anchor={x:pose.foot.x,y:pose.foot.y-(pose.visibleBody?103:46)};
        popupAnchors.set(unit.id,{...anchor,barTeam:unit.team});
        overlayFor(unit.id,y).bar={...anchor,unit};
        zhugeTopActors.push(() => drawZhugeUltimate(ctx,zhugeArt,aim,age, { body: art.heroUltimates?.zhugeBodyClear, rings: art.heroUltimates?.zhugeRings, air: art.heroUltimates?.zhugeRingsAir }));
        return [];
      }
      if (unit.hp && (caoFocus.has(unit.id) || zhouFocus.has(unit.id))) {
        foregroundActors.push(() => drawUnit(unit,y,bodyScale,air));
        return [];
      }
      if (air) {
        (unit.hero || unit.storyBossForm ? heroActors : airActors).push({ y, draw: () => {
          if (unit.airborne && !unit.hero && !unit.storyBossForm)
            drawTroopTeamMarker(ctx, unit, unit.x + air.sway, y - air.lift);
          drawUnit(unit, y, bodyScale, air);
        } });
        return [];
      }
      const actor = { y, draw: () => drawUnit(unit, y, bodyScale) };
      if (unit.hero || unit.storyBossForm) { heroActors.push(actor); return []; }
      return [actor];
    }),
    ...collectCoinDraws(ctx, art, state, debrisTime, coinCaptions.observe),
    ...present.map(({ team, cart }) => ({
      y: CART_BOUNDS[team].y + CART_BOUNDS[team].h,
      draw: () => {
        const cannon = cart.cannon;
        const detached = new Set(cart.debris.map(part => part.sprite));
        const motionTime = cart.hp > 0 ? animationTime : 0;
        const vibration = cartBodyBounce(motionTime);
        for (const [index, layer] of CART_LAYERS[team].entries()) if (layer.sprite !== `cart-${team}-shadow` && !detached.has(layer.sprite)) {
          const image = art[layer.sprite];
          if (!image) continue;
          const r = SPRITES[layer.sprite];
          const barrel = BARREL_INDEX[layer.sprite];
          const recoil = barrel === undefined ? 0 : barrelRecoil(cart, barrel, debrisTime);
          const x = r.x - (cannon?.flash?.dirX ?? 0) * recoil;
          const y = r.y - (cannon?.flash?.dirY ?? 0) * recoil + cartPartBounce(team, layer.sprite, index, motionTime, vibration);
          ctx.drawImage(image, x, y, r.w, r.h);
          if (hitTargets.has(cart.id) && layer.sprite === CART_FLASH_PART[team]) drawHitStamp(ctx, image, x, y, r.w, r.h);
        }
        const lord = LORDS[team];
        const activeCannon = lordInCombat(state.phase) && cart.hp > 0 ? cannon : undefined;
        const targetId = activeCannon?.aim?.targetId;
        const target = targetId ? unitsById.get(targetId) ?? present.find(({ cart }) => cart.id === targetId)?.cart : undefined;
        const pose = lordPose(lord, team, state.phase, activeCannon, target?.hp ? target : undefined, t);
        const healPose = team === 'ally' && rescue ? lordRescueWeight(cureAge) : 0;
        const footX = lord.x + pose.dx + 6 * healPose, footY = lord.y + lord.renderYOffset + vibration + pose.dy - 5 * healPose;
        if (team === 'ally' && rescue) rescueSource = { x: footX + 25, y: footY - 59 };
        const shadow = art[lord.shadow];
        if (shadow) {
          const w = SPRITES[lord.shadow].w * lord.shadowScale, h = SPRITES[lord.shadow].h * lord.shadowScale;
          // The shadow follows the platform step, but not the portrait's sway or recoil.
          ctx.drawImage(shadow, footX - w / 2, footY - h / 2, w, h);
        }
        const key = art[pose.sprite] ? pose.sprite : lordRestSprite(team, state.phase);
        const image = art[key];
        const attackAtlas = art[LORD_ATTACK_ATLAS];
        const cel = attackAtlas ? lordAttackFrame(lord, state.phase, activeCannon, target?.hp ? target : undefined, t) : undefined;
        if (!image && !cel) return;
        const frame = LORD_PORTRAITS[key];
        const scale = lord.height / LORD_SCALE_BASE;
        const x = -frame.footX * scale, y = -frame.footY * scale;
        const w = frame.w * scale, h = frame.h * scale;
        ctx.save();
        ctx.translate(footX, footY);
        if (attackAtlas && cel) {
          const cell = LORD_ATTACK_CELL;
          ctx.drawImage(attackAtlas, cel.column * cell.w, cel.row * cell.h, cell.w, cell.h, x, y, w, h);
        } else if (image) {
          const idle = Math.sin(t * 3 + (team === 'ally' ? 0 : 1));
          // Keep the legacy fallback motion if the atlas is unavailable.
          const recoil = !attackAtlas && activeCannon?.flash ? Math.max(0, 1 - (t - activeCannon.flash.at) / MUZZLE_FLASH_TIME) : 0;
          ctx.rotate((team === 'ally' ? -1 : 1) * (idle * .018 + (!attackAtlas && activeCannon?.aim ? -.045 : recoil * .14)));
          if (!attackAtlas) ctx.scale(1 + idle * .008, 1 - idle * .012);
          ctx.drawImage(image, x, y, w, h);
        }
        ctx.restore();
      },
    })),
  ];
  const demonEntrance = state.combat.demonLubuEntrance;
  if (demonEntrance) heroActors.push({ y: demonEntrance.y, draw: () => drawDemonLubuEntrance(ctx, art, demonEntrance) });
  const leap = state.combat.brawlerLeap;
  if (leap) {
    const ground = layout.entryRenderY('enemy', leap.y, leap.startY, leap.centerY);
    const frame = brawlerLeapFrame(art, leap.cel);
    if (frame && ground + 10 >= top) {
      actors.push({ y: ground - 1, draw: () => drawBrawlerShadow(leap.x, ground, leap.lift) });
      const actor = { y: ground, draw: () => drawBrawlerBoss(frame, leap.x, ground, leap.lift) };
      heroActors.push(actor);
    }
  }
  if (state.combat.demonLubuSkills && !rescue && !state.combat.result) {
    heroActors.push({ y: state.combat.demonLubuSkills.cast?.origin.y ?? 0,
      draw: () => drawDemonLubuEffects(ctx, art, state.combat.demonLubuSkills!, t, false) });
    for (const horse of state.combat.demonLubuSkills.horses) {
      heroActors.push({ y: horse.origin.y + horse.dir.y * horse.previous,
        draw: () => drawDemonLubuHorse(ctx, art, horse, t) });
    }
  }
  if (rescue?.actor === 'demon-lubu') {
    heroActors.push({ y: rescue.y, draw: () => {
      const boss = rescue.bossId ? unitsById.get(rescue.bossId) : undefined;
      if (cureAge < SCIENTIST_RESCUE.contact || !boss) drawDemonLubu(ctx, art, undefined, rescue.x, rescue.y, t);
      else {
        const frame = heroCombatFrame(art, 'hero-lu-bu', boss, t, false);
        animatedHero('hero-lu-bu', frame, rescue.x, rescue.y, 2 * GENERAL_SCALE * frame.scale, 'enemy', t, 0, false, false);
      }
    } });
  } else if (rescue) {
    const falling = cureAge < 0;
    const lift = falling ? (rescue.airborneLift ?? 0) * (1 - (rescueAge / RESCUE_LANDING_TIME) ** 2) : 0;
    const frame = rescue.actor === 'scientist' ? scientistRescueFrame(art, cureAge)
      : falling ? brawlerLeapFrame(art, 3) : brawlerRescueFrame(art, cureAge);
    if (frame) heroActors.push({ y: rescue.y, draw: () => {
      const gold = bossCoinGoldFlash(state.combat.bossHitCoins, rescue.bossId, hitTime);
      if (rescue.actor === 'scientist') drawBoss(frame, rescue.x, rescue.y, 1, gold);
      else {
        drawBrawlerShadow(rescue.x, rescue.y, lift);
        drawBrawlerBoss(frame, rescue.x, rescue.y, lift, gold);
      }
    } });
  }
  const projectiles = state.combat.projectiles;
  const remainingWaves = { ally: 0, enemy: 0 };
  if (approach) {
    const ground = layout.entryRenderY('enemy', approach.y, approach.startY, approach.centerY);
    const frame = scientistEntranceFrame(art, approach.centerY - approach.y);
    if (frame) heroActors.push({ y: ground, draw: () => drawBoss(frame, approach.x, ground) });
  }
  for (const shot of projectiles) if (shot.heroCast) remainingWaves[shot.team]++;
  for (const shot of projectiles) {
    const projectile = art.heroSkills?.guanYuNormal ? interpolateGuanYuFlight(shot, state.combatFrameRemainder) : shot;
    const pose = heroWavePose(projectile);
    if (pose) {
      // Every projectile keeps its main silhouette and depth. Trails and secondary marks have a budget.
      const detailed = remainingWaves[projectile.team]-- <= MAX_DETAILED_WAVES_PER_TEAM;
      heroActors.push({ y: pose.depthY, draw: () => drawProjectile(ctx, projectile, projectileAlpha, pose, detailed, art.heroSkills) });
    } else overlayProjectiles.push(projectile);
  }
  const heroCues = state.combat.heroSkillCues ?? [];
  for (const cue of heroCues) if (cue.kind === 'muzzle' || (cue.kind === 'chain' && !state.combat.result)) {
    heroActors.push({ y: cue.depthY, draw: () => drawHeroSkillCue(ctx, art.heroSkills, cue, hitTime) });
  }
  actors.sort((a, b) => a.y - b.y);
  const detail = detailForImpacts(impacts, shellMisses, hitTime);
  drawOrderGround(ctx, state.combat.orderVolley, hitTime);
  for (const miss of shellMisses) drawShellGround(ctx, miss, hitTime, compactEffects ? .65 : 1, detail.shell.has(miss));
  for (const hit of impacts) {
    if (hitTime >= hit.at && hitTime - hit.at < HIT_FLASH_TIME) hitTargets.add(hit.targetId);
    if (hit.kind === 'shell' && !hit.visualLift) drawShellGround(ctx, hit, hitTime, compactEffects && hit.target !== 'cart' ? .65 : 1, detail.shell.has(hit));
    else if (isSkillImpact(hit)) {
      if (!hit.caoUltimate && !hit.zhugeUltimate && !hit.zhouUltimate && detail.skill.has(hit))
        heroActors.push({ y: (hit.groundY ?? hit.y + 21) - .01, draw: () => drawSkillGround(ctx, hit, hitTime, art.heroSkills) });
      const pose = hit.target === 'soldier' ? skillHitPose(hit, hitTime) : undefined;
      if (pose) contactPoses.set(hit.targetId, pose);
    }
  }
  for (const actor of actors) actor.draw();
  for (const actor of airActors.sort((a, b) => a.y - b.y)) actor.draw();
  for (const actor of heroActors.sort((a, b) => a.y - b.y)) actor.draw();
  if (art.scientistBlink && !state.combat.result) {
    for (const unit of units) if (unit.hp && unit.scientistCast) drawScientistBlink(ctx, art.scientistBlink, unit.scientistCast, t);
  }
  for (const { cart } of present) drawCartDebris(ctx, art, cart, debrisTime, true);
  for (const { team, cart } of present) {
    drawCannonMuzzle(ctx, cart, debrisTime, !state.combat.result);
    const commander = state.combat.commanders?.[team];
    const order = commander?.lord ? commander.wave : commander?.skill;
    if (order) drawCommandFx(ctx, team, LORDS[team].x, LORDS[team].y, debrisTime - order.at);
    const heal = commander?.lord?.heal;
    if (heal) drawLordHeal(ctx, cart, heal.at, heal.count, debrisTime);
  }
  for (const swing of state.combat.swings) drawSwing(ctx, swing, debrisTime, art.heroSkills);
  for (const projectile of overlayProjectiles) drawProjectile(ctx, airborneProjectile(projectile, unitsById.get(projectile.targetId)),
    projectileAlpha, undefined, true, art.heroSkills);
  if (art.scientistCrush) {
    if (state.combat.scientistCrush) drawScientistCrush(ctx, art.scientistCrush, state.combat.scientistCrush, hitTime, compactEffects);
    for (const skill of state.combat.scientistHeroCrush ?? []) drawScientistCrush(ctx, art.scientistCrush, skill, hitTime, compactEffects);
  }
  if (art.scientistRift && state.combat.scientistRift) drawScientistRift(ctx, art, state.combat.scientistRift, hitTime, compactEffects);
  const presentHit = (hit: Impact): Impact => hit.visualLift ? { ...hit, y: hit.y - hit.visualLift } : hit;
  for (const hit of impacts) {
    if (hit.caoUltimate || hit.zhugeUltimate || hit.zhouUltimate) continue;
    if (hit.brawlerPunch && hit.direction && art.brawlerPunchFx && !rescue)
      drawBrawlerPunchFx(ctx, art.brawlerPunchFx, presentHit(hit), hit.direction, hitTime - hit.at, 'hit');
    else if (hit.kind === 'scientist-strike') drawScientistHit(ctx, art.scientistBlink, presentHit(hit), hitTime);
    else if (hit.kind === 'scientist-rift') drawScientistRiftHit(ctx, art.scientistRift, presentHit(hit), hitTime);
    else if (hit.kind !== 'scientist-crush') drawImpactFx(ctx, presentHit(hit), hitTime, hit.kind === 'shell' ? detail.shell.has(hit) : detail.skill.has(hit), art.heroSkills);
  }
  if (art.brawlerPunchFx && !state.combat.result) for (const fist of state.combat.brawlerFists ?? []) {
    const point = brawlerFistPoint(fist, t);
    drawBrawlerPunchFx(ctx, art.brawlerPunchFx, fist.origin, fist.aim, t - fist.at, 'fist', fist.boss, fist.contact, point);
  }
  // Cap only secondary visual stamps in crowds; damage and the primary skill remain untouched.
  const demonContacts = new Set<string>();
  for (const hit of impacts) if (hit.demonLubuImpact && hitTime >= hit.at && hitTime - hit.at < .36 && demonContacts.size < 12) {
    const key = `${hit.targetId}:${hit.at}`;
    if (!demonContacts.has(key)) { demonContacts.add(key); drawDemonLubuImpact(ctx, art, hit, hitTime); }
  }
  if (rescue && rescueSource && cureAge >= 0) drawScientistRescue(ctx, art, rescue, rescueSource, debrisTime - dropTime);
  for (const cue of heroCues) if (cue.kind !== 'muzzle' && cue.kind !== 'chain') drawHeroSkillCue(ctx, art.heroSkills, cue, hitTime);
  for (const miss of shellMisses) drawShellImpact(ctx, miss, hitTime, detail.shell.has(miss));
  drawOrderImpact(ctx, state.combat.orderVolley, hitTime);
  const caoStarts = caoArt && !preparing && !state.combat.result
    ? units.flatMap(u => u.hp && u.heroUltimate?.cast?.cao ? [u.heroUltimate.cast.startedAt] : []) : [];
  const caoMask = caoUltimateMaskAlpha(state.combat, t, caoStarts, caoWaves.length > 0, !!state.combat.result || preparing);
  const ultimateMask = zhugeFocus || zhouFocus.size ? .60 : caoMask;
  if (ultimateMask > 0 || caoFocus.size || zhugeFocus || zhouFocus.size) {
    if (ultimateMask > 0) {
      ctx.save(); ctx.globalAlpha=ultimateMask; ctx.fillStyle='#000';
      ctx.fillRect(minWorld.x,minWorld.y,maxWorld.x-minWorld.x,maxWorld.y-minWorld.y);
      ctx.restore();
    }
    for (const paint of foregroundActors) paint();
    if (caoArt) for (const wave of caoWaves) drawCaoWave(ctx,caoArt,wave,t);
    if (zhouArt) for (const strike of zhouStrikes) drawZhouStrike(ctx,zhouArt,strike,t);
  }
  if (caoArt) for (const hit of impacts) if(hit.caoUltimate) drawCaoContact(ctx,caoArt,presentHit(hit),hitTime);
  if (heroNames.length) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#fff';
    for (const { hero, team, x, y } of heroNames) {
      const name = HERO_NAMES[hero];
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2.5;
      ctx.strokeText(name, x, y);
      ctx.fillText(name, x, y);
      drawHeroTeamMarker(ctx, team, x - 31, y);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  const popupDepth = (hit: Impact) => {
    if (hit.target === 'cart') return Number.MAX_VALUE; // HUD cart popups are composed separately.
    const unit = unitsById.get(hit.targetId);
    return unit ? renderFootY(unit) : hit.groundY ?? hit.y;
  };
  const cartPopups: (() => void)[] = [];
  const captionObstacles: Rect[] = [...bossBodyObstacles];
  if (impacts.length) {
    const margin = Math.min(4, view.width / 4, view.height / 4);
    const min = layout.toWorld(margin - shake.x, margin - shake.y);
    const max = layout.toWorld(view.width - margin - shake.x, view.height - margin - shake.y);
    // Foreground units get first choice of nearby positions, without changing painter order.
    const frontFirst = [...impacts].sort((a, b) => popupDepth(b) - popupDepth(a));
    for (const { hit, bounds, paint } of layoutDamagePopups(ctx, art, frontFirst.map(presentHit), hitTime, popupAnchors,
      { ...min, w: max.x - min.x, h: max.y - min.y }, bossBodyObstacles)) {
      if (coinCaptions.active) captionObstacles.push(bounds);
      if (hit.target === 'cart') cartPopups.push(paint);
      else overlayFor(hit.targetId, popupDepth(hit)).popups.push(paint);
    }
  }
  const paintUnitBar = ({ unit, x, y }: NonNullable<UnitOverlay['bar']>) => {
    if (!unit.hero) { drawTroopHealth(ctx, art, unit, x, y, hitTime); return; }
    drawGeneralHealth(ctx, art, unit.team, x, y, unit.hp, unit.maxHp, trailingTroopHp(unit, hitTime));
    const ultimate = unit.team === 'ally' ? unit.heroUltimate : undefined;
    if (ultimate && !ultimate.cast && !heroUltimateReady(ultimate, t) && ultimate.cooldownReadyAt !== undefined) {
      const seconds = Math.max(0, Math.ceil(ultimate.cooldownReadyAt - t));
      ctx.save(); ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = '#322016'; ctx.fillStyle = '#ffe6a6';
      ctx.strokeText(`${seconds}s`, x - 39, y + 7); ctx.fillText(`${seconds}s`, x - 39, y + 7); ctx.restore();
    }
    if (unit.hero && (state.combat.progressions?.[unit.team] ?? (unit.team === 'ally' ? state.combat.progression : undefined))) {
      ctx.save();
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#4e2a19';
      ctx.lineWidth = 3;
      ctx.fillStyle = '#ffe5a8';
      ctx.strokeText(`Lv.${unit.heroLevel ?? 1}`, x + 39, y + 7);
      ctx.fillText(`Lv.${unit.heroLevel ?? 1}`, x + 39, y + 7);
      ctx.restore();
    }
  };
  if (coinCaptions.active) {
    for (const { bar } of unitOverlays.values()) if (bar) {
      const { x, y, unit } = bar;
      const heroBar = !!unit.hero;
      const w = heroBar ? GENERAL_BAR.base.w : unit.team === 'enemy' && unit.elite
        ? TROOP_HEALTH_BAR_WIDTH.enemyElite : TROOP_HEALTH_BAR_WIDTH.standard;
      const h = heroBar ? GENERAL_BAR.base.h : HUD_SPRITES['troop-hp-base'].h;
      captionObstacles.push({ x: x - w / 2, y, w: heroBar ? w + 50 : w, h });
    }
    for (const { x, y } of heroNames) captionObstacles.push({ x: x - 39, y: y - 10, w: 72, h: 20 });
    const insets = view.insets;
    const margin = Math.min(4, view.width / 4, view.height / 4);
    const min = layout.toWorld((insets?.left ?? 0) + margin - shake.x, (insets?.top ?? 0) + margin - shake.y);
    const max = layout.toWorld(view.width - (insets?.right ?? 0) - margin - shake.x, view.height - (insets?.bottom ?? 0) - margin - shake.y);
    coinCaptions.draw(ctx, { ...min, w: max.x - min.x, h: max.y - min.y }, captionObstacles);
  }
  // Keep each character's bar and digits together in the same back-to-front order as feet.
  for (const overlay of [...unitOverlays.values()].sort((a, b) => a.depth - b.depth)) {
    if (overlay.bar) paintUnitBar(overlay.bar);
    for (const paint of overlay.popups) paint();
  }
  // The ultimate cinematic is world-space but above units, names, health bars and
  // damage/coin captions. Screen HUD remains on top and is still interactive.
  if (zhugeTopActors.length) {
    ctx.save(); ctx.globalAlpha = 1;
    for (const paint of zhugeTopActors) paint();
    ctx.restore();
  }
  ctx.restore();

  // Cart health is screen HUD; keep its popups above its bars but under menus.
  const drawCartPopups = () => {
    if (!cartPopups.length) return;
    ctx.save();
    ctx.translate(layout.field.x + shake.x, layout.field.y + shake.y);
    ctx.scale(layout.scale, layout.scale);
    for (const paint of cartPopups) paint();
    ctx.restore();
  };
  if (composeHud) composeHud(drawCartPopups);
  else drawCartPopups();
  return shake;
}
