import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { useSwipe } from '../ui/swipe';
import { type Desk, type Entry } from './client';
import { Sheet } from './Sheet';
import { dateLabel, pct } from './MiniAttendance';
import { StepTitle } from './WorkStatus';
import { SeasonSky } from './SeasonSky';
import {
  compareTerms,
  seasonName,
  termReport,
  type Lens,
  type Report,
  type Season,
  type Term,
} from './terms';
import './semesterReview.css';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const mean = (n: number | null) => (n === null ? '—' : number.format(n));
const longDate = (date: string) =>
  new Date(date + 'T12:00Z').toLocaleDateString('ru-RU', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
  });
const labels = ['autumn', 'spring', 'compare'] as const;
type Page = 'attendance' | 'grades';
type Open = (season: Season, page: Page) => void;
type Jump = (date: string) => void;

export function SemesterReview({
  d,
  t,
  lens,
  change,
  open,
  work,
  journal,
}: {
  d: Desk;
  t: Term;
  lens: Lens;
  change: (s: Lens) => void;
  open: Open;
  work: (id: string) => void;
  journal: Jump;
}) {
  const [a, b] = useMemo(
    () => [termReport(d, t, 'autumn'), termReport(d, t, 'spring')],
    [d.records, d.today, t],
  );
  const index = labels.indexOf(lens);
  const swipe = useSwipe((step) => {
    const value = labels[index + step];
    if (!value) return false;
    change(value);
  });
  const switcher = useSwipe();
  return (
    <section class="se-review" aria-label="Семестры">
      <div
        class="se-switch"
        role="group"
        aria-label="Выбрать семестр"
        style={{ '--position': index }}
        {...switcher}
      >
        {labels.map((k) => (
          <button key={k} aria-pressed={k === lens} onClick={() => change(k)}>
            {k === 'compare' ? (
              <>
                <Icon name="swap" size={16} /> Сравнить
              </>
            ) : (
              seasonName(t, k)
            )}
          </button>
        ))}
      </div>
      <div class="se-stage" {...swipe}>
        {lens === 'compare' ? (
          <Comparison a={a} b={b} open={open} d={d} t={t} />
        ) : (
          <ReportCard
            key={lens}
            r={lens === 'autumn' ? a : b}
            d={d}
            t={t}
            open={open}
            change={change}
            journal={journal}
            work={work}
          />
        )}
      </div>
    </section>
  );
}

function ReportCard({
  r,
  t,
  d,
  open,
  work,
  change,
  journal,
}: {
  r: Report;
  t: Term;
  d: Desk;
  open: Open;
  work: (id: string) => void;
  change: (s: Lens) => void;
  journal: Jump;
}) {
  const [list, show] = useState<'works' | 'carry'>();
  const { score, practice, progress, started, closed, season } = r;
  const spring = season === 'spring';
  const date = spring ? t.first : t.last;
  const ready = !!score.lessons || !!r.grades.length;
  const items = list === 'works' ? r.works : r.carry;
  const left = progress.total - progress.submitted;
  const gradeChange = r.grades.some((g) => g.semester_date);
  const state = closed
    ? 'Семестр завершён'
    : !started
      ? 'Скоро начало'
      : d.today === t.last
        ? 'Последний день'
        : d.today === t.first
          ? 'Первый день'
          : 'Семестр идёт';
  return (
    <div class="se-page" data-season={season}>
      <div>
        <article class="se-cover">
          <header>
            <SeasonSky season={season} />
            <span>
              <Icon
                name={
                  closed ? 'check-circle' : started ? 'sparkle' : 'hourglass'
                }
                size={16}
              />
              {state}
            </span>
            <h2 aria-live="polite">{seasonName(t, season)}</h2>
            <button
              onClick={() => journal(date)}
              aria-label={'Открыть в журнале · ' + longDate(date)}
            >
              <Icon name="calendar-dots" size={15} />
              {spring ? 'Начало' : 'Конец'} · {longDate(date)}
              <Icon name="caret-right" size={13} />
            </button>
          </header>
          {started && (
            <div class="se-metrics">
              <button onClick={() => open(season, 'attendance')}>
                <span>
                  Посещаемость <Icon name="caret-right" size={13} />
                </span>
                <b>{pct(score.rate)}</b>
                <small>
                  {score.lessons ? 'Пропуски · ' + score.misses : 'Нет отметок'}
                </small>
              </button>
              <button onClick={() => open(season, 'grades')}>
                <span>
                  Средний балл <Icon name="caret-right" size={13} />
                </span>
                <b>{mean(r.mean)}</b>
                <small>
                  {r.grades.length ? 'Пятёрки · ' + r.fives : 'Нет оценок'}
                </small>
              </button>
            </div>
          )}
        </article>
        {!started && (
          <div class="se-coming">
            <h3>С чистого листа</h3>
            <p>
              С {longDate(t.first)} посещаемость и средний балл считаются
              заново. Осенние оценки останутся в итогах, а незакрытые работы — в
              задачах.
            </p>
            <button class="se-link" onClick={() => journal(t.first)}>
              Открыть первый день <Icon name="arrow-right" size={16} />
            </button>
          </div>
        )}
        {started && !ready && (
          <p class="se-info">
            {closed
              ? 'За семестр нет отметок и оценок.'
              : 'Показатели появятся после первой отметки или оценки.'}
          </p>
        )}
        {gradeChange && (
          <p class="se-info">
            Оценки после пересдачи учтены по дате первой попытки.
          </p>
        )}
      </div>
      <div class="se-side">
        {!!practice.logs.length && (
          <button class="se-row" onClick={() => journal(practice.logs[0].id)}>
            <Icon name="factory" size={22} />
            <span>
              <strong>Практика</strong>
              <small>
                Смен отработано · {practice.completed}
                {!!practice.known &&
                  ' · ' +
                    Math.floor(practice.minutes / 60) +
                    ' ч ' +
                    (practice.minutes % 60) +
                    ' мин'}
              </small>
            </span>
            <Icon name="caret-right" size={16} />
          </button>
        )}
        {started && !!progress.total && (
          <button
            class="se-work"
            aria-haspopup="dialog"
            onClick={() => show('works')}
          >
            <span>
              <strong>Учебные работы</strong>
              <b>
                {progress.percent}%<Icon name="caret-right" size={16} />
              </b>
            </span>
            <i>
              <i
                style={{
                  transform:
                    'scaleX(' + progress.submitted / progress.total + ')',
                }}
              />
            </i>
            <small>
              Сдано · {progress.submitted}
              <span>{left ? 'Осталось · ' + left : 'Всё сдано'}</span>
            </small>
          </button>
        )}
        {spring && !!r.carry.length && (
          <button
            class="se-row"
            aria-haspopup="dialog"
            onClick={() => show('carry')}
          >
            <Icon name="book-bookmark" size={21} />
            <span>
              <strong>Осталось закрыть · {r.carry.length}</strong>
              <small>Работы со сроком до {longDate(t.first)}</small>
            </span>
            <Icon name="caret-right" size={16} />
          </button>
        )}
        {started && ready && <Highlights report={r} />}
        <button
          class="se-row se-other"
          onClick={() => change(spring ? 'autumn' : 'spring')}
        >
          <Icon name={spring ? 'moon-stars' : 'sparkle'} size={23} />
          <span>
            <strong>
              {spring
                ? 'Осень ' + t.last.slice(0, 4)
                : d.today < t.first
                  ? 'Следующий семестр'
                  : 'Весна ' + t.first.slice(0, 4)}
            </strong>
            <small>
              {spring
                ? 'Итоги за прошлый семестр'
                : 'Начало · ' + longDate(t.first)}
            </small>
          </span>
          <Icon name="arrow-right" size={18} />
        </button>
      </div>
      {list && (
        <WorkList
          key={list}
          d={d}
          title={
            list === 'works'
              ? 'Работы · ' + seasonName(t, season)
              : 'Осталось закрыть'
          }
          rows={items}
          open={work}
          close={() => show(undefined)}
        />
      )}
    </div>
  );
}

function Highlights({ report: r }: { report: Report }) {
  const absent = new Set(
    r.attendance
      .filter((x) => x.data.status === 'absent')
      .map((x) => String(x.data.date)),
  );
  let run = 0,
    best = 0;
  for (const date of r.days) {
    run = absent.has(date) ? 0 : run + 1;
    best = Math.max(best, run);
  }
  const fixes = r.grades.filter((g) => {
    const history = g.data.previous;
    const first = Array.isArray(history) && history[0];
    return (
      typeof first === 'object' && first && first.grade < Number(g.data.grade)
    );
  }).length;
  if (best < 2 && !fixes) return null;
  return (
    <div class="se-highlights">
      {best >= 2 && (
        <div>
          <Icon name="flame" size={19} />
          <span>Лучшая серия без пропусков, дн.</span>
          <strong>{best}</strong>
        </div>
      )}
      {!!fixes && (
        <div>
          <Icon name="trend-up" size={19} />
          <span>Оценок улучшено</span>
          <strong>{fixes}</strong>
        </div>
      )}
    </div>
  );
}

function WorkList({
  d,
  rows,
  title,
  open,
  close,
}: {
  d: Desk;
  rows: Entry[];
  title: string;
  open: (id: string) => void;
  close: () => void;
}) {
  const [all, toggle] = useState(!rows.some((r) => !r.data.done));
  const [limit, more] = useState(15);
  const active = rows.filter((r) => !r.data.done);
  const list = (all ? rows.slice() : active).sort(
    (a, b) =>
      Number(!!a.data.done) - Number(!!b.data.done) ||
      String(a.data.due).localeCompare(String(b.data.due)),
  );
  return (
    <Sheet title={title} close={close} back>
      <div class="se-works">
        <small>Распределение по сроку сдачи · текущие статусы</small>
        {active.length !== rows.length && (
          <div class="se-toggle" role="group" aria-label="Фильтр работ">
            <button aria-pressed={!all} onClick={() => toggle(false)}>
              Осталось · {active.length}
            </button>
            <button aria-pressed={all} onClick={() => toggle(true)}>
              Все · {rows.length}
            </button>
          </div>
        )}
        {!list.length && <p role="status">Все работы закрыты</p>}
        {list.slice(0, limit).map((r) => (
          <button class="se-row" key={r.id} onClick={() => open(r.id)}>
            <span>
              <strong>{String(r.data.title)}</strong>
              <small>
                {[
                  d.subjects[String(r.data.subject)]?.short,
                  dateLabel(String(r.data.due)),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <StepTitle row={r} />
            </span>
            <Icon name="caret-right" size={16} />
          </button>
        ))}
        {list.length > limit && (
          <button class="se-link" onClick={() => more(limit + 15)}>
            Показать ещё
          </button>
        )}
      </div>
    </Sheet>
  );
}

function Difference({
  from,
  to,
  points = false,
}: {
  from: number | null;
  to: number | null;
  points?: boolean;
}) {
  if (from === null || to === null) return <small>—</small>;
  const digits = points ? 10 : 100;
  const delta = Math.round((to - from) * digits) / digits;
  return (
    <b class="se-difference" data-sign={Math.sign(delta)}>
      {delta > 0 ? '+' : ''}
      {number.format(delta)}
      {points ? ' п. п.' : ''}
    </b>
  );
}

function Comparison({
  a,
  b,
  d,
  t,
  open,
}: {
  a: Report;
  b: Report;
  d: Desk;
  t: Term;
  open: Open;
}) {
  const [equal, setEqual] = useState(false);
  const [grades, byGrade] = useState(
    (!b.score.lessons || !a.score.lessons) &&
      !!b.grades.length &&
      !!a.grades.length,
  );
  const { old, current, nDays, nGrades, subjects } = useMemo(
    () => compareTerms(a, b, equal),
    [a, b, equal],
  );
  const comparable = !!nDays || !!nGrades;
  const field = grades ? 'mean' : 'rate';
  const display = grades ? mean : pct;
  const ids = subjects.filter(
    (id) =>
      old.rows.get(id)?.[field] != null ||
      current.rows.get(id)?.[field] != null,
  );
  const name = (key: string) => d.subjects[key]?.short ?? key;
  const diff = (id: string) =>
    Math.abs(
      (old.rows.get(id)?.[field] ?? NaN) -
        (current.rows.get(id)?.[field] ?? NaN),
    );
  const order = (id: string) => (Number.isFinite(diff(id)) ? diff(id) : -1);
  ids.sort(
    (x, y) => order(y) - order(x) || name(x).localeCompare(name(y), 'ru'),
  );
  const labels = [seasonName(t, 'autumn'), seasonName(t, 'spring')];
  function metric(points: boolean) {
    const from = points ? old.score.rate : old.mean,
      to = points ? current.score.rate : current.mean;
    if (from === null && to === null) return null;
    const fmt = points ? pct : mean;
    return (
      <article class="se-pair">
        <header>
          <strong>{points ? 'Посещаемость' : 'Средний балл'}</strong>
          <Difference from={from} to={to} points={points} />
        </header>
        {[from, to].map((n, i) => (
          <button
            disabled={n === null}
            onClick={() =>
              open(i ? 'spring' : 'autumn', points ? 'attendance' : 'grades')
            }
          >
            <span>{labels[i]}</span>
            <i>
              <i
                style={{
                  transform: 'scaleX(' + (n ?? 0) / (points ? 100 : 5) + ')',
                }}
              />
            </i>
            <b>{fmt(n)}</b>
            <Icon name="caret-right" size={13} />
          </button>
        ))}
        <small>
          {equal && (points ? nDays : nGrades)
            ? points
              ? 'Учебных дней с начала · ' + nDays
              : 'Оценок с начала · ' + nGrades
            : (points ? 'Учтено уроков' : 'Учтено оценок') +
              ' · ' +
              (points ? old.score.lessons : old.count) +
              (b.started
                ? ' и ' + (points ? current.score.lessons : current.count)
                : '')}
        </small>
      </article>
    );
  }
  return (
    <div class="se-page se-compare">
      <div>
        {comparable ? (
          <div class="se-toggle" role="group" aria-label="Объём сравнения">
            <button aria-pressed={!equal} onClick={() => setEqual(false)}>
              Весь период
            </button>
            <button aria-pressed={equal} onClick={() => setEqual(true)}>
              Равный старт
            </button>
          </div>
        ) : (
          <div class="se-coming">
            <h3>Сравнение семестров</h3>
            <p>
              {!b.started
                ? 'С ' +
                  longDate(t.first) +
                  ' здесь можно будет сравнить посещаемость и средний балл за осень и весну.'
                : 'Для сравнения нужны отметки о посещении или оценки за оба семестра.'}
            </p>
          </div>
        )}
        {metric(true)}
        {metric(false)}
      </div>
      {!!subjects.length && comparable && (
        <div class="se-subjects">
          <h3>По предметам</h3>
          <div class="se-toggle" role="group" aria-label="Что сравнить">
            <button aria-pressed={!grades} onClick={() => byGrade(false)}>
              Посещаемость
            </button>
            <button aria-pressed={grades} onClick={() => byGrade(true)}>
              Средний балл
            </button>
          </div>
          {!!ids.length ? (
            <table>
              <thead>
                <tr>
                  <th>Предмет</th>
                  <th>Осень</th>
                  <th>Весна</th>
                  <th>Разница</th>
                </tr>
              </thead>
              <tbody>
                {ids.map((id) => {
                  const x = old.rows.get(id)?.[field] ?? null,
                    y = current.rows.get(id)?.[field] ?? null;
                  return (
                    <tr key={id}>
                      <th scope="row">{name(id)}</th>
                      <td>{display(x)}</td>
                      <td>{display(y)}</td>
                      <td>
                        <Difference from={x} to={y} points={!grades} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p class="se-info">Нет данных по этому показателю</p>
          )}
        </div>
      )}
    </div>
  );
}
