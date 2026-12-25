import type { CartPart, Team } from '../catalog.ts';
import { CART_BOUNCE } from './config.ts';

export const CART_BODY_PART = { ally: 'cart-ally-chassis', enemy: 'cart-enemy-floor' } as const satisfies Record<Team, CartPart>;

export function cartBodyBounce(time: number) {
  return Math.sin(time * CART_BOUNCE.bodyAngularSpeed) * CART_BOUNCE.bodyAmplitude;
}

/** Use the original layer index for the same offset in the intro and the field. */
export function cartPartBounce(team: Team, sprite: CartPart, index: number, time: number, body: number) {
  if (sprite === 'cart-ally-left-wheel' || sprite === 'cart-ally-right-wheel') return 0;
  if (sprite === 'cart-ally-decorative-wheel') return body * CART_BOUNCE.decorativeWheelRatio;
  if (sprite === CART_BODY_PART[team]) return body;
  return body + (Math.sin(time * CART_BOUNCE.partAngularSpeed + index) - Math.sin(index)) * CART_BOUNCE.partAmplitude;
}
