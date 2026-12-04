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
