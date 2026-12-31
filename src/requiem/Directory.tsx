import { useSwipe } from '../ui/swipe';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { ICONS, type IconName } from '../ui/iconData';
import type { Edit } from './Desk';
import { words, type Desk, type Stat } from './client';
import { lessonTasks,stageOf,steps } from './progress';
import { WorkMeter } from './WorkStatus';
import { Sheet } from './Sheet';
import { belowGoal, currentMargin } from './attendanceProjection';
import { staticMotion } from './motion';
import { AttendanceForecast, units } from './AttendanceForecast';
import { attendanceTone, termBounds, gradeDate } from './studyInsights';
import { clean, directoryData } from './directoryData';
import { notesFor, type BookTab } from './entries';
import './directory.css';

type Page = { kind: 'subject' | 'teacher'; key: string };
export type DirectoryView = {
  teachers: boolean;
  query: string;
  filter: boolean;
  trail: Page[];
  position: number;
  limit: number;
};
const pct = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('ru-RU') + '%';
const shortDate = (value: unknown) =>
  String(value).split('-').reverse().join('.');
function GoalSummary({ s }: { s: Stat }) {
  const m = currentMargin(s.attended, s.total, s.target, s.safety ?? 0);
  const known = s.remaining != null;
  const recovery =
    m.kind === 'recovery' && (!known || m.needed <= s.remaining!);
  const usable = s.reserve ?? (m.kind === 'reserve' ? m.available : null);
  return (
    <div>
      <small>
        {recovery ? 'До цели' : s.attainable === false ? 'Максимум' : 'Запас'}
      </small>
      <b>
        {recovery
          ? units(m.needed, s)
          : s.attainable === false
            ? pct(s.projected_full)
            : usable == null
              ? '—'
              : units(usable, s)}
      </b>
      <small>
        {recovery
          ? 'Подряд'
          : known
            ? 'За семестр'
            : usable === null
              ? 'По журналу'
              : 'Сейчас'}
      </small>
    </div>
  );
}

function subjectIcon(subject: Desk['subjects'][string]) {
  const name = (subject as { icon?: string }).icon;
  return name && Object.hasOwn(ICONS, name) ? (name as IconName) : 'book-open';
}

export function Directory({
  d,
  edit,
  initial,
  journal,
  forecast,
  records: openBook,
}: {
  forecast: () => void;
  records: (tab: BookTab, id: string, view: DirectoryView) => void;
  d: Desk;
  edit: Edit;
  initial: DirectoryView | null;
  journal: (day: string, start: string, view: DirectoryView) => void;
}) {
  const swipe = useSwipe();
  const [teachers, mode] = useState(initial?.teachers ?? false);
  const [allTasks, expandTasks] = useState(false);
  const [query, search] = useState(initial?.query ?? '');
  const [filter, only] = useState(initial?.filter ?? false);
  const [trail, go] = useState<Page[]>(initial?.trail ?? []);
  const [limit, more] = useState(initial?.limit ?? 6);
  const position = useRef(initial?.position ?? 0);
  const { names, staff, profiles, records, owner } = useMemo(
    () => directoryData(d),
    [d],
  );
  const page = trail.at(-1),
    id = page?.key ?? '';
  const subject =
    page?.kind === 'subject'
      ? d.stats.find((s) => s.subject === id)
      : undefined;
  const teacher = page?.kind === 'teacher' ? staff.get(id) : undefined;
  const profile = teacher ? profiles.get(id) : undefined;
  const name = subject ? names.get(id) : teacher;
  const list = subject
    ? records.filter((r) => r.data.subject === id)
    : teacher
      ? records.filter((r) => owner(r) === id)
      : [];
  const below = d.stats.filter(belowGoal);
  const q = clean(query);
  function open(p: Page) {
    position.current = 0;
    expandTasks(false);
    more(6);
    go(
      [
        ...trail.filter((t) => !(t.kind === p.kind && t.key === p.key)),
        p,
      ].slice(-2),
    );
  }
  function change(...args: Parameters<Edit>) {
    // Policy changes recalculate the entire forecast. Close its draft controls.
    if (args[0] === 'subject') go([]);
    edit(...args);
  }
  const showSubject = (key: string) => open({ kind: 'subject', key });
  const showTeacher = (key: string) => open({ kind: 'teacher', key });
  const close = () => go([]);
  const fields = (s: Stat) =>
    [
      d.subjects[s.subject].short,
      d.subjects[s.subject].full,
      names.get(s.subject),
    ].join(' ');
  const courses = d.stats.filter(
    (s) => (!filter || belowGoal(s)) && clean(fields(s)).includes(q),
  );
  const linked = (key: string) =>
    d.stats.filter((s) => clean(names.get(s.subject)) === key);
  const people = Array.from(staff)
    .sort((a, b) => a[1].localeCompare(b[1], 'ru'))
    .filter(([key, n]) =>
      clean([n, ...linked(key).map(fields)].join(' ')).includes(q),
    );
  const title = subject ? d.subjects[id].full : teacher;
  const term=termBounds(d);
  const grades = subject
    ? d.records
        .filter((r) => r.kind === 'grade' && r.data.subject === id && (!d.semester ||
          (String(r.data.date)<=d.today && gradeDate(r)>=term.start && gradeDate(r)<=term.end)))
        .sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)))
    : [];
  const noteList = teacher
    ? d.records.filter(
        (r) => r.kind === 'observation' && clean(r.data.teacher) === id,
      )
    : [];
  const details = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = details.current?.closest('dialog');
    if (dialog) {
      dialog.scrollTop = position.current;
      position.current = 0;
    }
  }, [page]);
  const notes = subject ? notesFor(d.records, id) : [];
  const tasks=subject?lessonTasks(d.records,id,'',true):[];
  function book(tab: BookTab, key = '') {
    openBook(tab, key, {
      teachers,
      query,
      filter,
      trail,
      position: details.current?.closest('dialog')?.scrollTop ?? 0,
      limit,
    });
  }
  function card(s: Stat) {
    const c = d.subjects[s.subject],
      person = names.get(s.subject);
    return (
      <button
        key={s.subject}
        type="button"
        class="dir-card rq-stat"
        data-attendance={attendanceTone(s.percent, s.target)}
        onClick={() => showSubject(s.subject)}
      >
        <span class="dir-icon">
          <Icon name={subjectIcon(c)} size={23} />
        </span>
        <span class="dir-name">
          <b>{c.short}</b>
          <small>{person || c.full}</small>
        </span>
        <span class="dir-gauge">
          <b>{pct(s.percent)}</b>
          <small>
            {s.percent === null ? 'Нет отметок' : 'Цель ' + s.target + '%'}
          </small>
        </span>
        <span aria-hidden="true" class="dir-track">
          <span
            style={{ width: Math.max(0, Math.min(s.percent ?? 0, 100)) + '%' }}
          />
          <em style={{ left: s.target + '%' }} />
        </span>
      </button>
    );
  }
  return (
    <section class="ny-directory">
      <div class="dir-tools">
        <div
          class="dir-switch" {...swipe}
          role="group"
          aria-label="Справочник"
          style={{ '--pane': teachers ? 1 : 0 }}
        >
          <button aria-pressed={!teachers} onClick={() => mode(false)}>
            Предметы
          </button>
          <button aria-pressed={teachers} onClick={() => mode(true)}>
            Преподаватели
          </button>
        </div>
        <div class="dir-search">
          <svg
            aria-hidden="true"
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="M15 15l6 6" />
          </svg>
          <input
            type="search"
            aria-label="Поиск по предмету или преподавателю"
            placeholder="Предмет или фамилия"
            value={query}
            onInput={(e) => search(e.currentTarget.value)}
          />
        </div>
      </div>
      <div class="bk-nav">
        <button onClick={() => book('grade')}>
          <Icon name="graduation-cap" size={18} />
          Оценки
        </button>
        <button onClick={forecast}>
          <Icon name="trend-up" size={18} />
          Прогноз
        </button>
        <button onClick={() => book('note')}>
          <Icon name="notepad" size={18} />
          Заметки
        </button>
      </div>
      <div class="dir-heading">
        <h2>{teachers ? 'Преподаватели' : 'Посещаемость'}</h2>
        {!teachers ? (
          <button aria-pressed={filter} onClick={() => only(!filter)}>
            Ниже цели · {below.length}
          </button>
        ) : (
          <button onClick={() => edit('teacher')}>
            <Icon name="plus" size={16} />
            Профиль
          </button>
        )}
      </div>
      <div class="dir-grid" key={teachers ? 'people' : 'disciplines'}>
        {teachers
          ? people.map(([key, n]) => (
              <button
                key={key}
                class="dir-person"
                onClick={() => showTeacher(key)}
              >
                <span class="dir-initial">{Array.from(n)[0]}</span>
                <span>
                  <b>{n}</b>
                  <small>
                    {linked(key)
                      .map((s) => d.subjects[s.subject].short)
                      .join(' · ') ||
                      (profiles.has(key)
                        ? 'Личный профиль'
                        : 'Записи в журнале')}
                  </small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
            ))
          : courses.map(card)}
      </div>
      {!(teachers ? people : courses).length && (
        <div class="dir-nothing" role="status">
          {q
            ? 'Совпадений нет'
            : teachers
              ? 'Пока нет преподавателей'
              : filter
                ? 'Нет предметов ниже цели'
                : 'Дисциплины пока не добавлены'}
          {!!(q || filter) && (
            <button
              onClick={() => {
                search('');
                only(false);
              }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      )}
      {title && (
        <Sheet title={title} close={close} scroll={position.current}>
          <div ref={details} class="dir-details" key={page?.kind + ':' + id}>
            {trail.length > 1 && (
              <button
                class="dir-link"
                onClick={() => {
                  more(6);
                  go(trail.slice(0, -1));
                }}
              >
                <Icon name="caret-left" size={17} />
                Назад
              </button>
            )}
            {subject && (
              <>
                {name && (
                  <button
                    class="dir-link"
                    onClick={() => showTeacher(clean(name))}
                  >
                    <Icon name="chalkboard-teacher" size={19} />
                    {name}
                    <Icon name="caret-right" size={15} />
                  </button>
                )}
                <div
                  class="dir-hero"
                  data-attendance={attendanceTone(
                    subject.percent,
                    subject.target,
                  )}
                >
                  <span class="ny-light" aria-hidden="true" />
                  <div>
                    <small>Посещаемость</small>
                    <strong>{pct(subject.percent)}</strong>
                    <small>Цель {subject.target}%</small>
                  </div>
                  <GoalSummary s={subject} />
                </div>
                <button
                  class="dir-link dir-predict"
                  onClick={() => {
                    const box =
                      details.current?.querySelector<HTMLElement>(
                        '.attendance-budget',
                      );
                    if (!box) return;
                    box.focus({ preventScroll: true });
                    box.scrollIntoView({
                      block: 'start',
                      behavior: staticMotion(box) ? 'instant' : 'smooth',
                    });
                  }}
                >
                  <Icon name="trend-up" size={18} />
                  Прогноз и личная цель
                  <Icon name="caret-down" size={15} />
                </button>
                <section class="bk-subject">
                  <div class="bk-nav">
                    <button onClick={() => book('note', id)}>
                      <Icon name="notepad" size={18} />
                      Заметки · {notes.length}
                    </button>
                    <button
                      onClick={() => change('note', undefined, { subject: id })}
                    >
                      <Icon name="plus" size={16} />
                      Заметка
                    </button>
                  </div>
                  <div class="dir-heading">
                    <h3>Работы · {tasks.length}</h3>
                    <button
                      onClick={() =>
                        change('task', undefined, {
                          subject: id,
                          due: d.date < d.today ? d.today : d.date,
                        })
                      }
                    >
                      <Icon name="plus" size={16} />
                      Задача
                    </button>
                  </div>
                  <WorkMeter rows={tasks}/>
                  {tasks.length > 0 && (
                    <div class="bk-open-work">
                      {(allTasks ? tasks : tasks.slice(0, 2)).map((t) => (
                        <button key={t.id} onClick={() => change('task', t.id)}>
                          <span>{String(t.data.title)}</span>
                          <small>{steps[stageOf(t.data)]}{!t.data.done&&' · '+shortDate(t.data.due)}</small>
                        </button>
                      ))}
                      {tasks.length > 2 && (
                        <button
                          aria-expanded={allTasks}
                          onClick={() => expandTasks(!allTasks)}
                        >
                          {allTasks ? 'Свернуть' : 'Ещё ' + (tasks.length - 2)}
                          <Icon name="caret-down" size={16} />
                        </button>
                      )}
                    </div>
                  )}
                </section>
                {subject.makeups ? <p>Отработок · {subject.makeups}</p> : null}
                <div class="dir-heading">
                  <h3>
                    <button
                      class="bk-all-grades"
                      onClick={() => book('grade', id)}
                    >
                      Оценки · {grades.length}
                      <Icon name="caret-right" size={16} />
                    </button>
                  </h3>
                  <button
                    onClick={() => change('grade', undefined, { subject: id })}
                  >
                    <Icon name="plus" size={16} />
                    Оценка
                  </button>
                </div>
                {grades.length ? (
                  <>
                    <p>
                      Средний балл{' '}
                      {subject.grades.mean?.toLocaleString('ru-RU') ?? '—'} ·{' '}
                      {subject.grades.fives === 0
                        ? 'Цель достигнута'
                        : subject.grades.fives === null
                          ? 'Цель пока недостижима'
                          : 'Пятёрок до цели ' +
                            subject.grades.target +
                            ' — ' +
                            subject.grades.fives}
                    </p>
                    <div class="dir-grades">
                      {grades.map((r) => (
                        <button
                          key={r.id}
                          aria-label={
                            String(r.data.title) +
                            ' · ' +
                            shortDate(r.data.date) +
                            ' · ' +
                            r.data.grade
                          }
                          onClick={() => change('grade', r.id)}
                        >
                          {r.data.grade}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p>{d.semester?'В этом семестре пока нет оценок':'Оценок пока нет'}</p>
                )}
              </>
            )}
            {teacher && (
              <>
                <div class="dir-heading">
                  <h3>Личные заметки</h3>
                  <button
                    onClick={() => change('teacher', profile?.id, { teacher })}
                  >
                    <Icon name="pencil-simple" size={16} />
                    {profile ? 'Изменить' : 'Добавить'}
                  </button>
                </div>
                {profile ? (
                  <div class="dir-teacher-notes">
                    <p>
                      Требовательность {profile.data.demand}/5 · Контроль{' '}
                      {profile.data.control}/5
                    </p>
                    {profile.data.tests && <p>{profile.data.tests}</p>}
                    {profile.data.note && <p>{profile.data.note}</p>}
                  </div>
                ) : (
                  <p>Здесь можно записать, как проходят зачёты и отработки.</p>
                )}
                <button
                  class="dir-link"
                  onClick={() =>
                    change('observation', undefined, {
                      teacher,
                      subject:
                        linked(id).length === 1 ? linked(id)[0].subject : '',
                    })
                  }
                >
                  <Icon name="plus" size={18} />
                  Добавить наблюдение
                </button>
                {noteList.length > 0 && (
                  <details>
                    <summary>Наблюдения · {noteList.length}</summary>
                    {noteList.map((r) => (
                      <button
                        class="dir-link"
                        key={r.id}
                        onClick={() => change('observation', r.id)}
                      >
                        {shortDate(r.data.date)} ·{' '}
                        {r.data.note || words[String(r.data.outcome)]}
                      </button>
                    ))}
                  </details>
                )}
                {linked(id).length > 0 && (
                  <>
                    <h3>Предметы</h3>
                    {linked(id).map(card)}
                  </>
                )}
              </>
            )}
            <h3>История занятий</h3>
            <div class="dir-history">
              {list.slice(0, limit).map((r) => (
                <button
                  key={r.id}
                  data-tone={r.data.status}
                  onClick={(e) => {
                    const top =
                      e.currentTarget.closest('dialog')?.scrollTop ?? 0;
                    journal(String(r.data.date), String(r.data.start), {
                      teachers,
                      query,
                      filter,
                      trail,
                      position: top,
                      limit,
                    });
                  }}
                >
                  <span>
                    {shortDate(r.data.date)} · {r.data.start}
                    <small>
                      {teacher
                        ? d.subjects[String(r.data.subject)]?.short
                        : r.data.teacher || name}
                    </small>
                  </span>
                  <b>{words[String(r.data.status)]}</b>
                  <Icon name="caret-right" size={14} />
                </button>
              ))}
            </div>
            {!list.length && <p>В этом семестре пока нет отметок</p>}
            {list.length > limit && (
              <button class="dir-link" onClick={() => more(limit + 12)}>
                Показать ещё · {list.length - limit}
              </button>
            )}
            {subject && (
              <AttendanceForecast
                stat={subject}
                edit={() => change('subject', id, { subject: id })}
              />
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
