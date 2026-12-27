import { trailingTroopHp } from '../battle/combat/damage.ts';
import { HUD_SPRITES } from '../battle/art.ts';
import type { Art, HudSprite } from '../battle/art.ts';
import { drawCartHealth, drawTroopHealth, TROOP_HEALTH_BAR_WIDTH } from '../battle/battle-ui.ts';
import { button, drawBattleCountdown, fill, modal, text } from '../battle/hud.ts';
import { battleLayout, clamp, NO_INSETS } from '../battle/layout.ts';
import type { Control, Rect, Viewport } from '../battle/layout.ts';
import { StoryState } from '../story/episode.ts';
import type { ChallengeState } from './state.ts';

export function challengeLayout(view: Viewport, state: ChallengeState, field = battleLayout(view)) {
  const i = view.insets ?? NO_INSETS;
  const wave = HUD_SPRITES['challenge-wave'];
  const track = HUD_SPRITES['challenge-progress-base'];
  const fillArt = HUD_SPRITES['challenge-progress-fill'];
  const flagArt = HUD_SPRITES['challenge-progress-marker'];
  const fillInset = fillArt.x - track.x;
  // Leave room for the part of the flag outside the track at either endpoint.
  const boundsWidth = track.w + 2 * Math.max(0, flagArt.w / 2 - fillInset);
  const scale = Math.min(field.scale, Math.max(1, view.width - i.left - i.right) / boundsWidth);
  const story = state instanceof StoryState;
  // Both modes use the same top HUD placement and safe-area fitting.
  const top = Math.max(field.toScreen(0, 34).y, i.top + 6, view.capsule ? view.capsule.y + view.capsule.h + 5 : 0);
  const halfWidth = boundsWidth * scale / 2;
  const mid = clamp(field.toScreen(360, 0).x, i.left + halfWidth, view.width - i.right - halfWidth);
  const place = ({ x, y, w, h }: Rect): Rect => ({ x: mid + (x - 360) * scale, y: top + (y - wave.y) * scale, w: w * scale, h: h * scale });
  const header = place(wave);
  const bar = place(track);
  const clock = { x: mid + 275 * scale, y: header.y + header.h / 2 };
  const objectiveCount = state instanceof StoryState ? state.combat.objectiveCount : state.combat.totalEnemies;
  const progress = clamp(state.combat.defeatedEnemies / objectiveCount, 0, 1);
  const progressFill = place({ ...fillArt, w: (track.w - 2 * fillInset) * progress });
  const flag = place(flagArt);
  const marker = { ...flag, x: progressFill.x + progressFill.w - flag.w / 2 };

  const { panel, ally: hp, readyHint } = field;
  const panelButton = (action: Control['action'], label: string, y: number): Control => ({
    action, label, rect: { x: panel.x + 17, y: panel.y + y, w: panel.w - 34, h: 48 },
  });
  const back = (y: number) => panelButton('back-modes', '返回主界面', y);
  const originalPause = field.controls('running')[0];
  const pauseFace = { ...field.pauseFace, y: field.pauseFace.y + top - field.toScreen(0, wave.y).y };
  const pauseRect = { ...originalPause.rect, y: clamp(pauseFace.y + (pauseFace.h - originalPause.rect.h) / 2, i.top, view.height - i.bottom - originalPause.rect.h) };
  // Keep the visible button and its touch target together if a capsule covers them.
  if (view.capsule && pauseRect.x < view.capsule.x + view.capsule.w + 6 && pauseRect.x + pauseRect.w > view.capsule.x - 6 &&
      pauseRect.y < view.capsule.y + view.capsule.h + 6 && pauseRect.y + pauseRect.h > view.capsule.y - 6) {
    const shift = view.capsule.y + view.capsule.h + 6 - pauseRect.y;
    pauseRect.y += shift;
    pauseFace.y += shift;
  }
  let controls: Control[];
  switch (state.phase) {
    case 'ready': {
      const [start, , backToModes] = field.controls('ready');
      controls = [{ ...start, label: story ? '开始探索' : '开始守卫', rect: { ...start.rect, x: readyHint.x, w: readyHint.w } }, backToModes];
      break;
    }
    case 'running': {
      controls = [{ ...originalPause, rect: pauseRect, label: story ? '暂停剧情' : '暂停闯关' }];
      break;
    }
    case 'paused': controls = [panelButton('resume', story ? '继续探索' : '继续守卫', 80), panelButton('reset', '重新准备', 129), back(178)]; break;
    default: controls = [panelButton('retry', story ? '重新探索' : '再闯一次', 97), back(151)]; break;
  }
  return { header, bar, clock, progress, progressFill, marker, scale, fieldScale: field.scale, panel, hp, readyHint, controls, pauseFace };
}

export function drawChallengeHud(ctx: CanvasRenderingContext2D, art: Art, view: Viewport, state: ChallengeState,
  layout = challengeLayout(view, state), drawPopups?: () => void) {
  const { header, bar, clock, progress, progressFill, marker, scale, fieldScale, panel, hp, readyHint, controls, pauseFace } = layout;
  const { combat } = state;
  const { ally } = combat.carts;
  ctx.save();
  const sprite = (key: HudSprite, r: Rect) => {
    const image = art.hud?.[key];
    if (image) ctx.drawImage(image, r.x, r.y, r.w, r.h);
  };
  sprite('challenge-wave', header);
  const story = state instanceof StoryState ? state : undefined;
  const wave = Math.min(combat.waveCount, Math.max(1, combat.waveNumber));
  const waveLabel = story?.combat.stageLabel ?? `第${wave}波`;
  text(ctx, waveLabel, header.x + header.w / 2, header.y + header.h / 2, (waveLabel.length > 4 ? 21 : 28) * scale, '#fff', true);
  sprite('challenge-progress-base', bar);
  if (progressFill.w > 0) sprite('challenge-progress-fill', progressFill);
  sprite('challenge-progress-marker', marker);
  const label = `${Math.floor(progress * 100)}%`;
  const x = bar.x + bar.w / 2, y = bar.y + bar.h / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${28 * scale}px sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4 * scale;
  ctx.strokeStyle = '#2b231f';
  ctx.strokeText(label, x, y);
  text(ctx, label, x, y, 28 * scale, '#fff', true);
  ctx.restore();

  if (story && (state.phase === 'running' || state.phase === 'paused')) {
    const { boss, stage, brawlerSlam } = story.combat;
    const bossY = bar.y + bar.h + 13 * scale;
    const transforming = stage === 'transform';
    if (boss && (boss.hp > 0 || transforming || trailingTroopHp(boss, story.debrisTime) > 0)) {
      // Match the field's scale, even when safe-area fitting shrinks the progress bar.
      drawTroopHealth(ctx, art, boss, x, bossY, story.debrisTime, { width: TROOP_HEALTH_BAR_WIDTH.storyBoss, scale: fieldScale });
      const label = transforming ? '能量失控，科学怪人正在变身！'
        : story.episode.id === 'lost-laboratory' ? `${story.episode.boss} · ${boss.storyBossForm === 1 ? '第一' : '第二'}形态`
        : brawlerSlam && !brawlerSlam.returning && brawlerSlam.landedAt === undefined ? '狂拳怪人 · 跃击震地' : story.episode.boss;
      text(ctx, label, x, bossY + HUD_SPRITES['troop-hp-base'].h * fieldScale + 14 * scale, 22 * scale, '#603721', true);
    } else if (state.phase === 'running') text(ctx, story.rescuing ? (story.episode.id === 'lost-laboratory' ? '博士已恢复原形 · 主公正在治疗' : '主公正在治愈首领')
      : stage === 'arrival' ? (story.episode.id === 'shattered-arena' ? '狂拳怪人从场外跃入' : '科学怪人正在走向战场中央') : story.episode.title, x, bossY + 6 * scale, 22 * scale, '#603721', true);
  }
  drawCartHealth(ctx, art, 'ally', hp, ally.hp, ally.maxHp, undefined, trailingTroopHp(ally, state.debrisTime));
  drawPopups?.();
  if (combat.timeLimit !== undefined && (state.phase === 'running' || state.phase === 'paused')) {
    drawBattleCountdown(ctx, clock, scale, combat.timeLimit - state.elapsed);
  }
  if (state.phase === 'running') {
    const pause = art.hud?.['pause-button'];
    if (pause) ctx.drawImage(pause, pauseFace.x, pauseFace.y, pauseFace.w, pauseFace.h);
    else button(ctx, controls[0]);
  }
  else {
    if (state.phase === 'ready') {
      fill(ctx, readyHint, 8, '#5d3829d9');
      text(ctx, combat.progression ? '开战后刷新卡牌招募武将' : '开战后武将按坑位自动登场', readyHint.x + readyHint.w / 2, readyHint.y + readyHint.h / 2, 12, '#fff0d2');
    } else {
      modal(ctx, view, panel);
      const center = panel.x + panel.w / 2;
      const label = { paused: story ? '剧情暂停' : '闯关暂停', won: story ? `${story.episode.boss}已治愈` : '守卫成功', lost: ally.hp > 0 && combat.timeLimitReached ? '闯关超时' : '战车失守' }[state.phase];
      const detail = state.phase === 'paused' ? '继续后恢复当前进度' : state.phase === 'won' && story ?
        ({ recruited: '他愿意同行，已加入召唤卡池。', healed: '他恢复了理智，这次选择留下。',
          'already-recruited': '他已是你的伙伴，可在卡池召唤。' }[story.outcome ?? 'healed']) :
        `击退 ${combat.defeatedEnemies}/${combat.totalEnemies} 名 · 战车 ${ally.hp}/${ally.maxHp}`;
      text(ctx, label, center, panel.y + 33, 25, '#603721', true);
      text(ctx, detail, center, panel.y + 60, 13, '#795035');
    }
    for (const ctl of controls) button(ctx, ctl);
  }
  ctx.restore();
}
