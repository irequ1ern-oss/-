import { TIME_ZONE } from '../core/time';
export interface Identity {
  username: string;
  role: 'Owner' | 'Admin' | 'Member';
  permissions: {accounts:boolean; schedule:boolean; catalog:boolean; ai:boolean};
  must_change: boolean;
}
export type Attempt = { date: string; grade: number };
export type Value = string | number | boolean | null | string[] | Attempt[];
export type Fields = Record<string, Value>;
export interface Entry {
  credit?: [number, number];
  semester_date?: string;
  automatic?: boolean;
  schedule_conflict?: boolean;
  kind: string;
  id: string;
  version: number;
  data: Fields;
  updated: string;
}
export interface Change {
  restore_auto?: boolean;
  kind: string;
  id: string;
  version: number;
  data: Fields | null;
}
export interface FieldSchema {
  type?: string;
  enum?: string[];
  default?: Value;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  format?: string;
  pattern?: string;
  anyOf?: FieldSchema[];
}
export interface Schema {
  properties: Record<string, FieldSchema>;
  required?: string[];
}
export interface Lesson {
  teacher?: string;
  date: string;
  start: string;
  end: string;
  subject: string;
  title: string;
  room: string;
}
export interface Train {
  number: string;
  dep: number;
  arr: number;
  leave: number;
  latest: number;
  tight: boolean;
  home: number | null;
  wait: number;
}
export interface Plan {
  home_at?: number | null;
  leave_home?: number | null;
  skip: string[];
  first: number | null;
  end: number | null;
  train: Train | null;
  away_saved: number | null;
  makeup: number;
  net: number | null;
  reasons: string[];
  blocked: string[];
  unknown: string[];
  minutes: number;
  risk_points: number;
  impacts: { subject: string; before: number | null; after: number; full?:number; target?:number; meets?:boolean }[];
}
export interface Stat {
  last_loss?: { date: string; start: string; status: string } | null;
  subject: string;
  attended: number;
  total: number;
  percent: number | null;
  reserve: number | null;
  required: number | null;
  unit: string;
  recent: number | null;
  projected_full: number | null;
  target: number;
  streak: number;
  makeups?: number;
  remaining?: number | null;
  safety?: number;
  attainable: boolean | null;
  grades: {
    mean: number | null;
    fives: number | null;
    target: number;
    count: number;
  };
}
export interface Substitution {
  number: number;
  start: string;
  end: string;
  previous: string | null;
  subject: string | null;
}
export interface StudyEvent {
  kind: 'exam' | 'visit' | 'practice';
  title: string;
  start?: string;
  when?: string;
  code?: string;
  room?: string;
  note?: string;
}
export type Placement = {
  shift:string; days:string[]; title?:string; start?:string|null; end?:string|null;
  since?:string; until?:string|null;
  rail?:boolean; ready_minutes?:number; home_minutes?:number|null;site_minutes?:number|null;
  margin?:number;boarding?:number;
  to_site?:number|null; from_site?:number|null; route_note?:string;
};
export type ShiftRide = {
  id:string; number:string; dep:number; arr:number; leave:number;
  latest:number; finish:number; delay:number;
};
export type ShiftRoutes = {in:ShiftRide[];out:ShiftRide[];leave:number|null;back:number|null};
export interface Desk {
  personal_rail?: {
    defaults: Fields;
    in: string;
    out: string;
    reminders?: { departures: boolean; lead: number; quiet: boolean; start: string; end: string; version: number };
    watch?: {
      revision: string;
      checked: string | null;
      source: 'channel' | 'press' | '';
      reports: Array<{ kind: 'schedule' | 'restored' | 'possible' | 'delay' | 'cancelled'; at: string; url: string; numbers: string[] }>;
      fetched: string | null;
      calendars: Partial<Record<'in' | 'out', { published: string; url: string; usable: boolean; trips: number }>>;
    };
    timetable?: {
      as_of: string;
      weekend: boolean;
      services: Pick<Entry, 'id' | 'data'>[];
    };
  };
  transit_feed?: boolean;
  photo_days?:string[];
  lesson_info?: Record<string,{subject:string;messages:number;impact?:{visit:number;miss:number}}>;
  model_hints_default?:boolean;
  semester?: {first:string; last:string; status:'pending'|'break'|'practice'|'off'|'scheduled'; plan:Placement; upcoming?:string[]; planned?:string[]|null;routes?:Record<string, ShiftRoutes>}|null;
  events?: StudyEvent[];
  next_exam?: (StudyEvent & { date: string }) | null;
  changed_days?: string[];
  substitutions?: { changes: Substitution[]; url: string | null; updated: string; reminder?: string } | null;
  achievements?: Record<string, {value:number; goal:number; earned:string | null; subject:string|null}>;
  ai_models?: {provider:string; model:string}[];
  calendar_revision?: string;
  records_revision?: string;
  username: string;
  date: string;
  today: string;
  records: Entry[];
  subjects: Record<string, { id: string; short: string; full: string; teacher?: string }>;
  lessons: Lesson[];
  tomorrow: Lesson[];
  stats: Stat[];
  tasks: (Fields & {
    _id: string;
    title: string;
    blocked: boolean;
    due: string;
  })[];
  scenario: Plan;
  strategies: string[];
  schemas: Record<string, Schema>;
}
export type WorkspaceRead = Omit<Desk,'schemas'|'records'> & {
  records: Desk['records']|null;
  schema_revision?: string;
  schemas: Desk['schemas']|null;
};
export type InitialRead = { current: {
  user:string;
  day:string;
  data:Promise<WorkspaceRead|null>;
} | null };

export class ApiError extends Error {
  constructor(readonly status:number, message:string) {super(message);}
}
export async function apiResponse(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  revision?: string,
): Promise<Response> {
  let r: Response;
  try {
    r = await fetch('/api/' + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      method: body === undefined ? 'GET' : 'POST',
      headers: body !== undefined ? { 'Content-Type': 'application/json' }
        : revision && path.startsWith('workspace?') ? {'X-Nyx-Records':revision} : {},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(
      'Связь с сервером прервалась. Введённые данные остаются в открытой форме.',
    );
  }
  if (!r.ok) {
    const payload = await r.json().catch(() => null);
    if (r.status === 401 && !['session', 'login'].includes(path))
      window.dispatchEvent(new Event('session-ended'));
    throw new ApiError(r.status,
      typeof payload?.detail === 'string'
        ? payload.detail
        : 'Сервер не смог обработать запрос',
    );
  }
  return r;
}
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  revision?: string,
): Promise<T> {
  // Bound JSON requests through body consumption. The AI stream has its own lifecycle.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, body === undefined ? 20000 : 45000);
  try {
    const response = await apiResponse(path, body, controller.signal, revision);
    return await response.json();
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted)
      throw new Error(body === undefined
        ? 'Сервер долго не отвечает. Повтори загрузку.'
        : 'Нет подтверждения от сервера. Проверь результат перед повторной отправкой.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
export const hm = (m: number | null | undefined) =>
  m == null
    ? '—'
    : String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0') +
      ':' +
      String(((m % 60) + 60) % 60).padStart(2, '0') +
      (m >= 1440
        ? ' +' + Math.floor(m / 1440)
        : m < 0
          ? ' ' + Math.floor(m / 1440)
          : '');
export const mins = (m: number | null) =>
  m === null ? 'нет данных' : m + ' мин';
export const titles: Record<string, string> = {
  teacher: 'Профиль преподавателя',
  attendance: 'Посещаемость',
  makeup: 'Отработка урока',
  subject: 'Профиль дисциплины',
  grade: 'Оценка',
  observation: 'Наблюдение о преподавателе',
  task: 'Задача',
  travel: 'Мой маршрут',
  trip: 'Рейс',
  ledger: 'Запись времени',
  strategy: 'Стратегия',
  critical: 'Обязательное занятие',
  memory: 'Память',
  note: 'Заметка',
  pulse: 'Самочувствие',
  term: 'Семестр',
  placement: 'Практика на заводе',
  decision: 'Решение',
  workshop: 'Рабочее пространство',
  assistant_profile:'Имя ассистента',
  chat_settings: 'Модель и стиль',
  rule: 'Правило',
};
export const labels: Record<string, string> = {
  date: 'Дата',
  start: 'Начало',
  minutes_present: 'Минут на уроке',
  lesson_date: 'Дата исходного урока',
  end: 'Окончание',
  subject: 'Предмет',
  teacher: 'Преподаватель',
  status: 'Отметка',
  target: 'Личная цель посещаемости, %',
  reserve: 'Неприкосновенный запас в единицах учёта',
  remaining: 'Осталось до конца семестра в единицах учёта',
  unit: 'Единица учёта',
  late_rule: 'Как учитывать опоздание',
  excused_rule: 'Как учитывать уважительную причину',
  partial_rule: 'Как учитывать частичное присутствие',
  required: 'Обязательное присутствие',
  mastery: 'Освоение, 1–5',
  importance: 'Значимость, 1–5',
  makeup: 'Время на восполнение одного урока, мин',
  goal_grade: 'Целевая оценка',
  grade: 'Оценка',
  title: 'Название',
  outcome: 'Последствие',
  note: 'Комментарий',
  category: 'Категория',
  due: 'Срок',
  priority: 'Приоритет, 1–5',
  minutes: 'План, мин',
  repeat_days: 'Повтор через дней (0 — однократно)',
  spent: 'Факт, мин',
  done: 'Завершено',
  portable: 'Можно сделать в дороге',
  depends: 'Предыдущая задача',
  link: 'Ссылка',
  station: 'Место посадки по дороге домой',
  destination: 'Место высадки по дороге домой',
  metro: 'До посадки на транспорте, мин',
  walk: 'До посадки пешком, мин',
  cushion: 'Комфортный запас, мин',
  boarding: 'До начала посадки, мин',
  last_mile: 'От высадки до дома, мин',
  number: 'Название или номер',
  direction: 'Направление',
  departure: 'Отправление',
  arrival: 'Прибытие',
  overnight: 'Прибытие на следующий день',
  cancelled: 'Отменён',
  delay: 'Задержка, мин',
  time_weight: 'Свободное время, 1–5',
  grade_weight: 'Успеваемость, 1–5',
  attendance_weight: 'Посещаемость, 1–5',
  travel_weight: 'Дорога, 1–5',
  waiting_weight: 'Ожидание, 1–5',
  debt_weight: 'Долги, 1–5',
  comfort_weight: 'Комфорт, 1–5',
  rest_weight: 'Отдых, 1–5',
  self_weight: 'Предпочтение самообучения, 1–5',
  risk_weight: 'Риск, 1–5',
  recovery_weight: 'Отработки, 1–5',
  protect_required: 'Защитить обязательные уроки',
  protect_debts: 'Защитить предметы с долгами',
  source: 'Источник',
  confidence: 'Достоверность, %',
  active: 'Актуально',
  text: 'Текст',
  sleep: 'Сон, ч',
  fatigue: 'Усталость, 1–5',
  provider: 'Провайдер',
  model: 'Модель',
  style: 'Стиль',
  prompt: 'Личная инструкция',
  actual: 'Фактическая чистая экономия, мин',
  when: 'Условие',
  at: 'Время (МСК)',
  enabled: 'Включено',
  workload_lab: 'Сравнение задач со свободными окнами',
  compact: 'Компактные панели',
  reduced_motion: 'Упрощённые эффекты',
  control: 'Контроль посещений, 1–5',
  demand: 'Требовательность, 1–5',
  makeup_difficulty: 'Сложность отработки, 1–5',
  independent: 'Можно освоить самостоятельно',
  tests: 'Контрольные и обязательные работы',
  weekdays_only: 'Только по будням',
  require_lessons: 'Есть уроки',
  require_debts: 'Есть долги',
  condition_mode: 'Совпадение условий',
  quiet_start: 'Тихие часы с',
  quiet_end: 'Тихие часы до',
  lead: 'Предупредить за, мин',
};
export const words: Record<string, string> = {
  Shay: 'Разговорный',
  Analyst: 'Аналитический',
  present: 'Был',
  absent: 'Пропуск',
  partial: 'Был частично',
  recorded: 'Фактические минуты или один посещённый урок',
  credit: 'Засчитать полностью',
  miss: 'Включить как пропуск',
  omit: 'Исключить из расчёта',
  excused: 'Уважительная',
  late: 'Опоздал',
  lesson: 'Уроки',
  minute: 'Минуты',
  none: 'Без последствий',
  remark: 'Замечание',
  makeup: 'Отработка',
  debt: 'Долг',
  material: 'Пропущен материал',
  other: 'Другое',
  practice: 'Практическая',
  exam: 'Контрольная',
  course: 'Курсовая',
  personal: 'Личное',
  reminder: 'Напоминание',
  homework: 'Домашняя работа',
  out: 'Домой',
  in: 'Из дома',
  sleep: 'Сон',
  class: 'Занятия',
  travel: 'Дорога',
  wait: 'Ожидание',
  gap: 'Окно',
  self: 'Самообразование',
  project: 'Проект',
  rest: 'Отдых',
  free: 'Свободное время',
  fact: 'Факт',
  observation: 'Наблюдение',
  strategy: 'Стратегия',
  episode: 'Событие',
  morning: 'Утренний брифинг',
  departure: 'Время выхода',
  deadline: 'Близкий дедлайн',
  evening: 'Итоги дня',
};
export function download(
  name: string,
  data: string,
  type = 'application/json',
) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function localStamp(at: string) {
  return new Date(at).toLocaleString('ru-RU', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
