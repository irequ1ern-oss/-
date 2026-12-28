/** All inputs use the subject's selected unit, either whole lessons or minutes. */
export function attendanceProjection(
  attended: number,
  total: number,
  remaining: number,
  missed: number,
  target: number,
  emergency: number,
) {
  const units = total + remaining;
  const required = Math.max(0, Math.ceil((target * units) / 100) - attended);
  const margin = remaining - required;
  const credited = attended + remaining - missed;
  return {
    percent: units ? Math.round((1000 * credited) / units) / 10 : null,
    maximum: units
      ? Math.round((1000 * (attended + remaining)) / units) / 10
      : null,
    reachesTarget: units ? 100 * credited >= target * units : null,
    attainable: units ? margin >= 0 : null,
    available: Math.max(0, margin - emergency),
    shortBy: Math.max(0, -margin),
    required,
  };
}

/** Consecutive units from the journal as it stands, with no guessed end date. */
export function currentMargin(
  attended: number,
  total: number,
  target: number,
  safety: number,
) {
  if (!total) return { kind: 'empty' } as const;
  if (!target) return { kind: 'unlimited' } as const;
  const surplus = 100 * attended - target * total;
  if (surplus < 0) {
    if (target === 100) return { kind: 'unreachable' } as const;
    return {
      kind: 'recovery',
      needed: Math.ceil(-surplus / (100 - target)),
    } as const;
  }
  const untilGoal = Math.floor(surplus / target);
  return {
    kind: 'reserve',
    available: Math.max(0, untilGoal - safety),
    untilGoal,
  } as const;
}

type Goal = { attended: number; total: number; target: number };
const distance = (s: Goal) => 100 * s.attended - s.target * s.total;
export function belowGoal(s: Goal) {
  return s.total > 0 && distance(s) < 0;
}

/** Rank against each personal goal before rounding, keeping empty journals last. */
export function rankGoals<T extends Goal>(stats: T[]) {
  return stats
    .map((stat) => ({
      stat,
      gap: stat.total ? distance(stat) / stat.total : null,
      below: belowGoal(stat),
    }))
    .sort((a, b) => (a.gap ?? 101) - (b.gap ?? 101));
}
