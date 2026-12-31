import type { ComponentChildren } from 'preact';
import { useState, useRef, useMemo, useLayoutEffect } from 'preact/hooks';
import { useSwipe } from '../ui/swipe';
import { clean, directoryData } from './directoryData';
import { Sheet } from './Sheet';
import { roomLabel } from './DayLine';
import { gapMinutes } from './lessonClock';
import { Instrument } from './Instrument';
import { Icon } from '../ui/Icon';
import type { Lesson, Desk, Fields } from './client';
import type { Edit } from './Desk';
import { deadline, lessonTasks, gradesByWork, attempts } from './progress';
import { notesFor, displayDay } from './entries';
import { termBounds, gradeDate, creditScore } from './studyInsights';
import { average } from './terms';
import { StepTitle, WorkMeter } from './WorkStatus';

const rate = (n: number | null | undefined) =>
  n == null
    ? '—'
    : n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
export function lessonDraft(
  kind: 'task' | 'note' | 'grade',
  d: Desk,
  l: Lesson,
): Fields {
  const subject = l.subject;
  if (kind === 'grade')
    return { subject, date: d.date > d.today ? d.today : d.date };
  const lesson = d.date + '.' + l.start;
  if (kind === 'note') return { subject, lesson };
  return { subject, lesson, due: d.date < d.today ? d.today : d.date };
}

const tabs = ['Урок', 'Работы', 'Заметки', 'Оценки'];
export type LessonView = {
  tab: number;
  scroll: number;
  limit: number;
  archive?: boolean;
};

function TeacherSheet({
  name,
  d,
  lesson,
  edit,
  close,
}: {
  name: string;
  d: Desk;
  lesson: Lesson;
  edit: Edit;
  close: () => void;
}) {
  const { profiles, names } = directoryData(d);
  const match = clean(name);
  const profile = profiles.get(match);
  const others = Array.from(names)
    .filter(([id, n]) => clean(n) === match && id !== lesson.subject)
    .map(([id]) => d.subjects[id]?.full)
    .filter(Boolean);
  const observations = d.records
    .filter((r) => r.kind === 'observation' && clean(r.data.teacher) === match)
    .sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)));
  return (
    <Sheet title={name} close={close}>
      <div class="lh-profile">
        <small>Преподаватель</small>
        <strong>{d.subjects[lesson.subject]?.full || lesson.title}</strong>
        {others.map((subject) => (
          <span key={subject}>{subject}</span>
        ))}
        {!!profile?.data.tests && <p>{String(profile.data.tests)}</p>}
        {!!profile?.data.note && <p>{String(profile.data.note)}</p>}
      </div>
      <div class="lh-items">
        <button onClick={() => edit('teacher', profile?.id, { teacher: name })}>
          <Icon name="pencil-simple" size={18} />
          {profile ? 'Мои пометки' : 'Добавить пометки'}
        </button>
        <button
          onClick={() =>
            edit('observation', undefined, {
              teacher: name,
              subject: lesson.subject,
              date: d.date > d.today ? d.today : d.date,
            })
          }
        >
          <Icon name="plus" size={18} />
          Записать наблюдение
        </button>
        {observations.map((r) => (
          <button key={r.id} onClick={() => edit('observation', r.id)}>
            <span>
              <small>
                {displayDay(String(r.data.date), d.today)} ·{' '}
                {d.subjects[String(r.data.subject)]?.short}
              </small>
              <b>{String(r.data.note || 'Наблюдение')}</b>
            </span>
            <Icon name="caret-right" size={16} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function LessonHub({
  d,
  lesson,
  edit,
  discuss,
  change,
  children,
  initial,
  next,
  advance,
}: {
  d: Desk;
  lesson: Lesson;
  edit: Edit;
  discuss?: (view: LessonView) => void;
  change?: ComponentChildren;
  children: ComponentChildren;
  initial?: LessonView;
  next?: Lesson;
  advance: (start: string) => void;
}) {
  const { subject, start } = lesson;
  const info = d.lesson_info?.[start];
  const { impact, messages } =
    info?.subject === subject ? info : { impact: undefined, messages: 0 };
  const key = d.date + '.' + start;
  const stat = d.stats.find((s) => s.subject === subject);
  const { start: first, end: last } = termBounds(d, d.date);
  const otherTerm = !!d.semester && termBounds(d).start !== first;
  const percent = otherTerm
    ? creditScore(
        d.records.filter(
          (r) =>
            r.kind === 'attendance' &&
            r.data.subject === subject &&
            String(r.data.date) >= first &&
            String(r.data.date) <= last,
        ),
      ).rate
    : stat?.percent;
  const { works, notes, grades } = useMemo(
    () => ({
      works: lessonTasks(d.records, subject, key, true),
      notes: notesFor(d.records, subject, key),
      grades: d.records
        .filter(
          (r) =>
            r.kind === 'grade' &&
            r.data.subject === subject &&
            (!d.semester ||
              (String(r.data.date) <= d.today &&
                gradeDate(r) >= first &&
                gradeDate(r) <= last)),
        )
        .sort((a, b) => String(b.data.date).localeCompare(String(a.data.date))),
    }),
    [subject, key, d.records, d.semester, d.today, first, last],
  );
  const mean = otherTerm ? average(grades) : stat?.grades.mean;
  const [teacher, show] = useState(false);
  const [tab, choose] = useState(initial?.tab ?? 0);
  const [limit, more] = useState(initial?.limit ?? 12);
  const [direction, slide] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const name = lesson.teacher?.trim() || d.subjects[subject]?.teacher?.trim();
  const subjectTitle = d.subjects[subject]?.full || lesson.title;
  const breakLength = next ? gapMinutes(lesson, next) : 0;
  const [history, archive] = useState(initial?.archive ?? false);
  const closed = works.filter((r) => r.data.done);
  const active = works.filter((r) => !r.data.done);
  const past = !!closed.length && (history || !active.length);
  const rows = past ? closed : active;
  const scores = useMemo(() => gradesByWork(d.records), [d.records]);
  const counts = [0, works.length, notes.length, grades.length];
  const visibleCount = tab === 1 ? rows.length : counts[tab];
  function select(index: number) {
    if (index < 0 || index >= tabs.length || index === tab) return false;
    const dialog = root.current?.closest('dialog');
    if (dialog?.scrollTop) dialog.scrollTop = 0;
    slide(index > tab ? 1 : -1);
    more(12);
    choose(index);
  }
  const swipe = useSwipe((step) => select(tab + step));
  const visited = useRef(false);
  useLayoutEffect(() => {
    const el = root.current?.closest('dialog');
    if (!el || visited.current) return;
    visited.current = true;
    // The next lesson shares its sheet. Reset only its inner scroll position.
    el.scrollTop = initial?.scroll ?? 0;
  }, []);
  const kind = tab === 1 ? 'task' : tab === 2 ? 'note' : 'grade';
  return (
    <div class="lh" ref={root}>
      <section class="ny-detail">
        <div class="lh-scene">
          <Instrument />
          <time dateTime={d.date}>{d.date.split('-').reverse().join('.')}</time>
          <strong>
            {lesson.start}–{lesson.end}
          </strong>
          <div class="lh-room">
            <Icon name="map-pin" size={16} />
            {roomLabel(lesson.room)}
          </div>
        </div>
        {(subjectTitle !== lesson.title || lesson.title.length > 13) && (
          <p>{subjectTitle}</p>
        )}
        <div class="lh-actions">
          {name && (
            <button
              class="lh-teacher"
              aria-haspopup="dialog"
              onClick={() => show(true)}
            >
              <Icon name="chalkboard-teacher" size={19} />
              <span>{name}</span>
              <Icon name="caret-right" size={13} />
            </button>
          )}
          {discuss && (
            <button
              class="lh-talk"
              aria-label="Обсуждение пары"
              onClick={() =>
                discuss({
                  tab,
                  limit,
                  archive: past,
                  scroll: root.current?.closest('dialog')?.scrollTop || 0,
                })
              }
            >
              <Icon name="users-three" size={18} />
              Обсудить{!!messages && <b>{messages > 99 ? '99+' : messages}</b>}
            </button>
          )}
        </div>
      </section>
      {change}
      <div class="lh-pages" {...swipe}>
        <div
          class="lh-tabs"
          role="group"
          aria-label="Разделы занятия"
          style={{ '--idx': tab }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const buttons = Array.from(
              e.currentTarget.querySelectorAll('button'),
            );
            const focused = buttons.findIndex((b) => b === e.target);
            const to =
              (focused < 0 ? tab : focused) + (e.key === 'ArrowRight' ? 1 : -1);
            if (buttons[to]) {
              select(to);
              buttons[to].focus({ preventScroll: true });
            }
          }}
        >
          {tabs.map((label, i) => (
            <button
              key={label}
              aria-label={counts[i] ? label + ' · ' + counts[i] : label}
              aria-pressed={tab === i}
              onClick={() => select(i)}
            >
              {label}
              {!!counts[i] && (
                <small aria-hidden>{counts[i] > 9 ? '9+' : counts[i]}</small>
              )}
            </button>
          ))}
        </div>
        <div class="lh-pane" key={tab} data-turn={direction}>
          {tab === 0 ? (
            <>
              <div class="pw-forecast">
                <div>
                  <small>Посещаемость</small>
                  <strong>{rate(percent)}</strong>
                  {stat && <small>Цель {stat.target}%</small>}
                </div>
                <button
                  aria-label="Оценки по предмету"
                  onClick={() => select(3)}
                >
                  <span>
                    Средний балл <Icon name="caret-right" size={13} />
                  </span>
                  <strong>
                    {mean != null
                      ? mean.toLocaleString('ru-RU', {
                          maximumFractionDigits: 2,
                        })
                      : '—'}
                  </strong>
                  <span>
                    {grades.length
                      ? 'Оценок · ' + grades.length
                      : 'Добавить оценку'}
                  </span>
                </button>
                {impact && (
                  <div class="pw-outcome">
                    <span>
                      С уроком <b>{rate(impact.visit)}</b>
                    </span>
                    <span>
                      При пропуске{' '}
                      <b data-below={impact.miss < (stat?.target ?? 0)}>
                        {rate(impact.miss)}
                      </b>
                    </span>
                  </div>
                )}
              </div>
              {children}
              {next && (
                <button
                  class="lh-next"
                  onClick={(e) => {
                    const el = e.currentTarget.closest('dialog');
                    el?.querySelector<HTMLButtonElement>(
                      'header button',
                    )?.focus({ preventScroll: true });
                    advance(next.start);
                  }}
                >
                  <Icon name="clock" size={18} />
                  <span>
                    Дальше · {next.start}
                    {breakLength > 0 && ' · Перемена ' + breakLength + ' мин'}
                    <b>
                      {next.title}
                      {next.room ? ' · ' + roomLabel(next.room) : ''}
                    </b>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              )}
            </>
          ) : (
            <>
              <button
                class="lh-add"
                onClick={() =>
                  edit(kind, undefined, lessonDraft(kind, d, lesson))
                }
              >
                <Icon name="plus" size={19} />
                {tab === 1
                  ? 'Новая задача'
                  : tab === 2
                    ? 'Заметка к уроку'
                    : 'Добавить оценку'}
              </button>
              {tab === 1 && <WorkMeter rows={works} />}
              {tab === 1 && !!closed.length && (
                <div
                  class="wk-switch"
                  role="group"
                  aria-label="Работы по предмету"
                >
                  <button
                    aria-pressed={!past}
                    disabled={!active.length}
                    onClick={() => {
                      archive(false);
                      more(12);
                    }}
                  >
                    В работе · {active.length}
                  </button>
                  <button
                    aria-pressed={past}
                    onClick={() => {
                      archive(true);
                      more(12);
                    }}
                  >
                    Сдано · {closed.length}
                  </button>
                </div>
              )}
              {!counts[tab] && (
                <div class="lh-blank" role="status">
                  <Icon
                    name={
                      tab === 1
                        ? 'check-square'
                        : tab === 2
                          ? 'notepad'
                          : 'graduation-cap'
                    }
                    size={31}
                  />
                  {tab === 1
                    ? 'Открытых работ по предмету нет'
                    : tab === 2
                      ? 'По этому предмету пока нет заметок'
                      : 'По этому предмету пока нет оценок'}
                </div>
              )}
              <div class="lh-items">
                {tab === 1 &&
                  rows.slice(0, limit).map((r) => (
                    <button key={r.id} onClick={() => edit('task', r.id)}>
                      <span>
                        <b>{String(r.data.title)}</b>
                        <small>
                          {r.data.lesson === key ? 'К этому уроку · ' : ''}
                          {r.data.done
                            ? 'Сдана'
                            : deadline(String(r.data.due), d.today)}
                          {!r.data.done &&
                            scores.has(r.id) &&
                            ' · Оценка ' + scores.get(r.id)?.data.grade}
                        </small>
                      </span>
                      {!r.data.done && <StepTitle row={r} />}
                      {!!r.data.done && scores.has(r.id) && (
                        <strong data-grade={scores.get(r.id)?.data.grade}>
                          {String(scores.get(r.id)?.data.grade)}
                        </strong>
                      )}
                      <Icon name="caret-right" size={14} />
                    </button>
                  ))}
                {tab === 2 &&
                  notes.slice(0, limit).map((r) => (
                    <button key={r.id} onClick={() => edit('note', r.id)}>
                      <span>
                        <small>
                          {r.data.lesson === key
                            ? 'К этому уроку'
                            : 'По предмету'}
                        </small>
                        <b>{String(r.data.title)}</b>
                        {!!r.data.text && (
                          <em>{String(r.data.text).slice(0, 180)}</em>
                        )}
                      </span>
                      <Icon name="caret-right" size={16} />
                    </button>
                  ))}
                {tab === 3 &&
                  grades.slice(0, limit).map((r) => (
                    <button key={r.id} onClick={() => edit('grade', r.id)}>
                      <strong data-grade={r.data.grade}>
                        {String(r.data.grade)}
                      </strong>
                      <span>
                        <b>{String(r.data.title || lesson.title)}</b>
                        <small>
                          {displayDay(String(r.data.date), d.today)}
                          {!!r.data.work && ' · Работа'}
                          {!!attempts(r.data).length && ' · Исправлено'}
                        </small>
                      </span>
                      <Icon name="caret-right" size={16} />
                    </button>
                  ))}
                {visibleCount > limit && (
                  <button onClick={() => more(limit + 12)}>
                    Показать ещё · {visibleCount - limit}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {teacher && name && (
        <TeacherSheet
          name={name}
          d={d}
          lesson={lesson}
          edit={edit}
          close={() => show(false)}
        />
      )}
    </div>
  );
}
