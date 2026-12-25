import { SHELL_IMPACT_TIME } from './combat/config.ts';
import type { Impact, ShellMiss } from './combat/model.ts';
import { selectImpactDetail } from './render/impact-budget.ts';
import { SKILL_BURST_TIME, isSkillImpact } from './skill-impact-fx.ts';

const policy = { shellLifetime: SHELL_IMPACT_TIME, skillLifetime: SKILL_BURST_TIME, isSkillImpact };

export function detailForImpacts(impacts: readonly Impact[], misses: readonly ShellMiss[], time: number) {
  return selectImpactDetail(impacts, misses, time, policy);
}
