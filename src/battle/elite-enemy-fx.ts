// VFX Studio loop cells, packed at half size without trimming the registered foot point.
const CELL = 128;
const COUNT = 4;
const FRAME_TIME = .24;
const LOOP_TIME = COUNT * FRAME_TIME;

/** The caller has already applied the soldier's foot transform and fade. */
export function drawEliteEnemyAura(ctx: CanvasRenderingContext2D, image: CanvasImageSource, bodyWidth: number,
  bodyHeight: number, age: number) {
  const phase = Math.max(0, age) % LOOP_TIME;
  const frame = Math.min(COUNT - 1, Math.floor(phase / FRAME_TIME));
  const breath = .5 - .5 * Math.cos(phase / LOOP_TIME * Math.PI * 2);
  const w = bodyWidth * 1.77, h = bodyHeight * 1.44;
  ctx.save();
  ctx.globalAlpha *= .62 + .10 * breath;
  ctx.drawImage(image, frame * CELL, 0, CELL, CELL, -w / 2, bodyHeight * .03 - h * .89, w, h);
  ctx.restore();
}
