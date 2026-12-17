import type { Desk } from './client';

// The groups are stable even if the device has no name list.
const teacherGroups = [
  ['ig', 'mss', 'pfo'],
  ['mdk0402', 'mdk0601', 'matved'],
  ['obp'],
  ['bzh'],
  ['mdk0401'],
  ['history'],
];
export const teacherLabels = Object.fromEntries(
  teacherGroups.flatMap((ids, index) =>
    ids.map((id) => [id, 'Преподаватель ' + (index + 1)]),
  ),
);
export function teacherNames(text: string, subjects: Desk['subjects']) {
  const aliases = new Map<string, string>([['Ист. России', 'history']]);
  for (const [id, s] of Object.entries(subjects)) {
    aliases.set(s.short, id);
    aliases.set(s.full, id);
  }
  const names: Record<string, string> = {};
  for (const [, name, links] of text.matchAll(
    /^- \*\*\[\[([^\]|\r\n]+)\]\]\*\*\s*—\s*(.+)$/gm,
  )) {
    if (!name.trim() || name.length > 120) continue;
    for (const [, title] of links.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const id = aliases.get(title.trim());
      if (id) names[id] = name.trim();
    }
  }
  if (!Object.keys(names).length) throw Error('В файле нет знакомых предметов');
  return names;
}
export function localDefaults(username: string) {
  try {
    const data = JSON.parse(
      localStorage.getItem('nyx.teachers.' + username) ?? '{}',
    );
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, v]) => typeof v === 'string' && v.length <= 120,
      ),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}
