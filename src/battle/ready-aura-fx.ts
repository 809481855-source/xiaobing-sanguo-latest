/** Cosmetic-only per-entity ready transitions. Weak keys avoid retaining old battles. */
const transitions = new WeakMap<object, { ready: boolean; started: number; time: number }>();

export function readyFlashAge(entity: object, ready: boolean, time: number): number | undefined {
  let state = transitions.get(entity);
  if (!state || time < state.time) {
    state = { ready: false, started: time, time };
    transitions.set(entity, state);
  }
  if (ready && !state.ready) state.started = time;
  state.ready = ready;
  state.time = time;
  return ready ? Math.max(0, time - state.started) : undefined;
}

/** First an all-body gold flash, then a moving band constrained to the body. */
export function readyFlashPose(age: number | undefined): { opacity: number; sweep?: number } | undefined {
  if (age === undefined || age < 0 || age >= .68) return;
  if (age < .18) return { opacity: .72 * Math.sin(Math.PI * age / .18) };
  return { opacity: .7 * Math.sin(Math.PI * (age - .18) / .5), sweep: (age - .18) / .5 };
}
