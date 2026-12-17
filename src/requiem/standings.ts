export type Metric = 'xp' | 'month' | 'count' | 'legends';
export type Scores = Record<Metric, number>;

// Equal scores share a place. Keep the original order within ties.
export function standings<T extends Scores>(players: T[], metric: Metric) {
  let rank = 0;
  return players
    .filter((p) => p[metric] > 0)
    .sort((a, b) => b[metric] - a[metric])
    .map((p, i, list) => {
      if (!i || list[i - 1][metric] !== p[metric]) rank = i + 1;
      return { ...p, rank };
    });
}
