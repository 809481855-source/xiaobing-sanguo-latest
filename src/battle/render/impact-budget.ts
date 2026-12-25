import type { Impact, ShellMiss } from '../combat/model.ts';

type ImpactDetailPolicy = Readonly<{
  shellLifetime: number;
  skillLifetime: number;
  isSkillImpact: (hit: Impact) => boolean;
}>;

const MAX_SKILL_BURSTS = 5;
const MAX_SHELL_BURSTS = 3;

/** Budget decorative layers only: damage, reactions and damage numbers use the original event lists. */
export function selectImpactDetail(impacts: readonly Impact[], misses: readonly ShellMiss[], time: number,
  { shellLifetime, skillLifetime, isSkillImpact }: ImpactDetailPolicy) {
  const skill = new Set<Impact>();
  const shell = new Set<Impact | ShellMiss>();
  const skillTargets = new Set<string>();
  const activeShell = (event: Impact | ShellMiss) => event.at <= time && time - event.at < shellLifetime;
  // Protect readable armor hits before adding impacts on soldiers or missed shells.
  for (let i = impacts.length - 1; i >= 0 && shell.size < MAX_SHELL_BURSTS; i--) {
    const hit = impacts[i];
    if (hit.kind === 'shell' && hit.target === 'cart' && activeShell(hit)) shell.add(hit);
  }
  for (let i = impacts.length - 1; i >= 0; i--) {
    const hit = impacts[i], age = time - hit.at;
    if (age < 0) continue;
    if (hit.kind === 'shell') {
      if (shell.size < MAX_SHELL_BURSTS && activeShell(hit)) shell.add(hit);
    } else if (skill.size < MAX_SKILL_BURSTS && age < skillLifetime && isSkillImpact(hit) && !skillTargets.has(hit.targetId)) {
      skill.add(hit);
      skillTargets.add(hit.targetId);
    }
  }
  for (let i = misses.length - 1; i >= 0 && shell.size < MAX_SHELL_BURSTS; i--) {
    if (activeShell(misses[i])) shell.add(misses[i]);
  }
  return { skill, shell };
}
