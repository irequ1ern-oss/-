import { useMemo, useState } from 'preact/hooks';
import {
  counted,
  percentage,
  studyInsights,
  type Counts,
} from './studyInsights';
import type { Desk } from './client';

const fmt = (n: number) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const pct = (n: number | null) => (n === null ? '—' : fmt(n) + '%');
const dateLabel = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
function Breakdown({ title, c }: { title: string; c: Counts }) {
  const n = percentage(c);
  return (
    <li>
      <div>
        <strong>{title}</strong>
        <b>{pct(n)}</b>
      </div>
      <progress
        max={100}
        value={n ?? 0}
        aria-label={'Посещаемость · ' + title}
      />
      <small>
        Посещено {c.present + c.late + c.partial} из {counted(c)} · пропуски{' '}
        {c.absent} · опоздания {c.late}
        {c.excused ? ' · уважительные ' + c.excused : ''}
      </small>
    </li>
  );
}
export function Statistics({
  d,
  journal,
}: {
  d: Desk;
  journal: (when?: string, start?: string) => void;
}) {
  const [length, choose] = useState(
    Number(d.records.find((r) => r.kind === 'workshop')?.data.stats_days ?? 28),
  );
  const [group, by] = useState<'subject' | 'day'>('subject');
  const end = d.date < d.today ? d.date : d.today;
  const { start, current, previous } = useMemo(
    () => studyInsights(d.records, end, length),
    [d.records, end, length],
  );
  const total = current.total,
    rate = percentage(total),
    prev = percentage(previous.total);
  const delta =
    rate === null || prev === null ? null : Math.round((rate - prev) * 10) / 10;
  const missed = d.records
    .filter(
      (r) =>
        r.kind === 'attendance' &&
        !r.schedule_conflict &&
        r.data.status === 'absent' &&
        String(r.data.date) >= start &&
        String(r.data.date) <= end,
    )
    .sort((a, b) =>
      (String(b.data.date) + b.data.start).localeCompare(
        String(a.data.date) + a.data.start,
      ),
    );
  const subjects = [...current.subjects.entries()].sort(
    (a, b) => (percentage(a[1]) ?? 101) - (percentage(b[1]) ?? 101),
  );
  return (
    <section class="rq-card study-stats">
      <h1 class="page-title">Посещаемость</h1>
      <div class="rq-segment" aria-label="Период статистики">
        {[7, 28, 90].map((n) => (
          <button key={n} aria-pressed={length === n} onClick={() => choose(n)}>
            {n} дней
          </button>
        ))}
      </div>
      <p class="subtle">
        {dateLabel(start)} — {dateLabel(end)}
      </p>
      {current.makeupCount > 0 && (
        <p>
          Закрыто отработок за период · {current.makeupCount}
          {current.makeupMinutes > 0 &&
            ' · записано ' + current.makeupMinutes + ' мин'}
        </p>
      )}
      {!current.days ? (
        <div class="study-empty">
          <h3>За эти дни нет отметок</h3>
          <p>Заполни прошедшие уроки или выбери другой период.</p>
          <button onClick={() => journal()}>Открыть журнал</button>
        </div>
      ) : (
        <>
          <div class="study-rate">
            <svg class="ny-rate" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="44" />
              <circle
                cx="50"
                cy="50"
                r="44"
                pathLength="100"
                stroke-dasharray={String(rate ?? 0) + ' 100'}
              />
            </svg>
            <strong>{pct(rate)}</strong>
            <span>
              Посещено {total.present + total.late + total.partial} из{' '}
              {counted(total)}
            </span>
          </div>
          <small>
            {delta === null
              ? 'Для сравнения нужны учтённые уроки в обоих периодах.'
              : (delta > 0 ? '+' : '') +
                fmt(delta) +
                ' п. п. к предыдущим ' +
                length +
                ' дням (' +
                pct(prev) +
                ', уроков: ' +
                counted(previous.total) +
                ')'}
          </small>
          <div class="stat-spectrum" aria-label="Распределение отметок">
            {(
              [
                ['present', 'Был'],
                ['absent', 'Пропуск'],
                ['late', 'Опоздал'],
                ['partial', 'Частично'],
                ['excused', 'Уважительная'],
              ] as const
            ).map(
              ([key, label]) =>
                total[key] > 0 && (
                  <span
                    key={key}
                    data-tone={key}
                    style={{ flex: total[key] }}
                    title={label + ' · ' + total[key]}
                  />
                ),
            )}
          </div>
          {missed.length > 0 && (
            <details class="ny-misses">
              <summary>Пропуски · {missed.length}</summary>
              {missed.map((r) => (
                <button
                  key={r.id}
                  onClick={() =>
                    journal(String(r.data.date), String(r.data.start))
                  }
                >
                  <span>
                    {d.subjects[String(r.data.subject)]?.short ??
                      String(r.data.subject)}
                  </span>
                  <small>
                    {dateLabel(String(r.data.date))} · {String(r.data.start)} ›
                  </small>
                </button>
              ))}
            </details>
          )}
          <details class="ny-metrics">
            <summary>Подробная статистика</summary>
            <div class="study-numbers">
              {[
                ['Дней с отметками', current.days],
                ['Пропущено уроков', total.absent],
                [
                  'Известно пропущенных минут',
                  total.present + total.absent + total.partial
                    ? current.missedMinutes
                    : '—',
                ],
                ['Частично посещено', total.partial],
                [
                  'Минут присутствия с известной длительностью',
                  total.present + total.absent + total.partial
                    ? current.knownMinutes
                    : '—',
                ],
                ['Опозданий', total.late],
                ['По уважительной', total.excused],
                ['Предметов', subjects.length],
              ].map(([label, value]) => (
                <div key={label}>
                  <b>{value}</b>
                  <small>{label}</small>
                </div>
              ))}
            </div>
          </details>
          <div class="rq-segment">
            <button
              aria-pressed={group === 'subject'}
              onClick={() => by('subject')}
            >
              По предметам
            </button>
            <button aria-pressed={group === 'day'} onClick={() => by('day')}>
              По дням недели
            </button>
          </div>
          {group === 'day' &&
            current.weeklyDates.some((w) => w.missed >= 2) && (
              <div class="study-pattern">
                <strong>Повторяющиеся пропуски</strong>
                {current.weeklyDates.map(
                  (w, i) =>
                    w.missed >= 2 && (
                      <p key={i}>
                        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'][i]} · хотя
                        бы один пропуск в {w.missed} из {w.logged} отмеченных
                        дней.
                      </p>
                    ),
                )}
              </div>
            )}
          <ul class="study-bars">
            {group === 'subject'
              ? subjects.map(([id, c]) => (
                  <Breakdown
                    key={id}
                    title={d.subjects[id]?.full ?? id}
                    c={c}
                  />
                ))
              : current.weekdays.map(
                  (c, i) =>
                    counted(c) + c.excused > 0 && (
                      <Breakdown
                        key={i}
                        title={
                          [
                            'Понедельник',
                            'Вторник',
                            'Среда',
                            'Четверг',
                            'Пятница',
                            'Суббота',
                            'Воскресенье',
                          ][i]
                        }
                        c={c}
                      />
                    ),
                )}
          </ul>
        </>
      )}
      <GradeSummary
        records={d.records}
        subjects={d.subjects}
        start={start}
        end={end}
      />
      <small>
        Расчёт по отмеченным урокам. Опоздание и частичное присутствие
        засчитывают урок. Для опоздания фактическое число минут неизвестно.
        Уважительные и незаполненные уроки исключены из этого показателя. В
        бюджете дисциплины действуют выбранные для неё правила.
      </small>
    </section>
  );
}

function GradeSummary({
  records,
  subjects,
  start,
  end,
}: {
  records: Desk['records'];
  subjects: Desk['subjects'];
  start: string;
  end: string;
}) {
  const grades = records.filter(
    (r) =>
      r.kind === 'grade' &&
      String(r.data.date) >= start &&
      String(r.data.date) <= end,
  );
  const groups = new Map<string, number[]>();
  for (const r of grades) {
    const key = String(r.data.subject);
    const values = groups.get(key) ?? [];
    values.push(Number(r.data.grade));
    groups.set(key, values);
  }
  const mean = (values: number[]) =>
    fmt(values.reduce((a, b) => a + b, 0) / values.length);
  return (
    <details class="grade-breakdown">
      <summary>Оценки за период · {grades.length}</summary>
      {grades.length ? (
        <>
          <p>
            Средний балл <b>{mean(grades.map((r) => Number(r.data.grade)))}</b>
          </p>
          <div class="grade-counts">
            {[5, 4, 3, 2].map((n) => (
              <span key={n}>
                «{n}» × {grades.filter((r) => r.data.grade === n).length}
              </span>
            ))}
          </div>
          <ul>
            {[...groups].map(([key, values]) => (
              <li key={key}>
                {subjects[key]?.short ?? key} · {mean(values)}{' '}
                <small>({values.length} оц.)</small>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>За выбранный период оценок пока нет.</p>
      )}
    </details>
  );
}
