import { useMemo, useState } from 'preact/hooks';
import {
  counted,
  percentage,
  studyInsights,
  type Counts,
} from './studyInsights';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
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
export function Statistics({ d, journal, openLesson }: {
  d: Desk;
  journal: () => void;
  openLesson: (day: string, start: string) => void;
}) {
  const [detail, inspect] = useState(false);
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
  const subjects = [...current.subjects.entries()].sort(
    (a, b) => (percentage(a[1]) ?? 101) - (percentage(b[1]) ?? 101),
  );
  const absences = d.records.filter(r => r.kind === 'attendance' && !r.schedule_conflict &&
    r.data.status === 'absent' && String(r.data.date) >= start && String(r.data.date) <= end)
    .sort((a,b) => b.id.localeCompare(a.id));
  return (
    <section class="rq-card study-stats">
      <h1 class="page-title">Аналитика</h1><h2>Посещаемость за период</h2>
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
      <GradeSummary
        records={d.records}
        subjects={d.subjects}
        start={start}
        end={end}
      />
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
          <button onClick={journal}>Открыть журнал</button>
        </div>
      ) : (
        <>
          <div class="study-rate">
            <strong>{pct(rate)}</strong>
            <span>
              Посещено {total.present + total.late + total.partial} из{' '}
              {counted(total)} уроков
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
            {([['present','Был'],['absent','Пропуск'],['late','Опоздал'],
              ['partial','Частично'],['excused','Уважительная']] as const).map(([key,label]) =>
              total[key] > 0 && <span key={key} data-tone={key} style={{flex:total[key]}}
                title={label + ' · ' + total[key]} />)}
          </div>
          {absences.length > 0 && <button class="absences" onClick={() => inspect(true)} aria-haspopup="dialog">
            <Icon name="calendar-x" size={20}/>Пропуски · {absences.length}<Icon name="caret-right" size={18}/>
          </button>}
          {detail && <Sheet title="Пропуски" close={() => inspect(false)}>
            <p>{dateLabel(start)} — {dateLabel(end)}</p>
            {absences.map(({id,data}) => <button key={id} class="absence-link"
              onClick={() => openLesson(String(data.date),String(data.start))}>
              <span>{d.subjects[String(data.subject)]?.short ?? String(data.subject)}
                <small>{dateLabel(String(data.date))} · {data.start}–{data.end}</small></span>
              <Icon name="caret-right" size={18}/>
            </button>)}
          </Sheet>}
          <div class="study-numbers">
            {[
              ['Дней с отметками', current.days],
              ['Был весь урок', total.present],
              [
                'Пропущено минут¹',
                total.present + total.absent + total.partial
                  ? current.missedMinutes
                  : '—',
              ],
              ['Частично посещено', total.partial],
              [
                'Минут на уроках¹',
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
      <small>
        ¹ Минуты учтены только для уроков с известной длительностью присутствия. Расчёт по отмеченным урокам. Опоздание и частичное присутствие
        засчитывают урок. Для опоздания фактическое число минут неизвестно.
        Уважительные и незаполненные уроки исключены из этого показателя. В бюджете дисциплины действуют выбранные для неё правила.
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
