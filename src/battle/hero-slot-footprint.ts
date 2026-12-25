import type { Point } from './layout.ts';

// Measured inner dark ellipse of hero-slot.png, excluding its outer ornamental tips.
export function heroSlotFootprint(center: Point) {
  return { x: center.x - 2.0625, y: center.y + .4375, w: 76, h: 51 };
}
