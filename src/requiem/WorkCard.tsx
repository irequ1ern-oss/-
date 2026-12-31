import type { ComponentType } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { Sheet } from './Sheet';
import { Files } from './Resources';
import { StepTitle, StepOptions } from './WorkStatus';
import { displayDay, lessonLink } from './entries';
import { api, words, type Entry, type Desk, type Fields } from './client';
import {
  attempts,
  deadline,
  gradesByWork,
  moveTask,
  stageOf,
  workGradeData,
  workTeacher,
  type Stage,
} from './progress';
import type { EditorProps } from './Editor';
import { directoryData } from './directoryData';
import { Folio } from './Folio';

export function Trail({ data, today }: { data: Fields; today: string }) {
  const list = attempts(data);
  if (!list.length) return null;
  const all = [...list, { grade: Number(data.grade), date: String(data.date) }];
  return (
    <div class="wk-history">
      <strong>История исправлений</strong>
      <ol>
        {all.map(({ grade, date }, i) => (
          <li key={i}>
            {i > 0 && <Icon name="caret-right" size={14} />}
            <span>
              <b data-score={grade}>{grade}</b>
              <time dateTime={date}>{displayDay(date, today)}</time>
            </span>
          </li>
        ))}
      </ol>
      <small>В средний балл входит только последняя оценка.</small>
    </div>
  );
}

export function WorkCard({
  desk: d,
  entry: row,
  closed,
  saved,
  Form,
}: {
  desk: Desk;
  entry: Entry;
  closed: () => void;
  saved: () => Promise<void>;
  Form: ComponentType<EditorProps>;
}) {
  const [view, change] = useState<'edit' | 'grade' | 'link' | 'stage'>();
  const close = () => change(undefined);
  const [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [stale, warn] = useState(false);
  const t = row.data;
  const subject = d.subjects[String(t.subject)];
  const owner = useMemo(
    () =>
      workTeacher(d, row) ||
      (subject ? directoryData(d).names.get(String(t.subject)) : ''),
    [d, row],
  );
  const grade = gradesByWork(d.records).get(row.id);
  const candidates = d.records
    .filter(
      (r) => r.kind === 'grade' && !r.data.work && r.data.subject === t.subject,
    )
    .sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)));
  const link = lessonLink(t.lesson);
  const blocked =
    !!t.depends &&
    !d.records.find((r) => r.kind === 'task' && r.id === t.depends)?.data.done;
  const due = String(t.due);
  function open(next: typeof view) {
    if (stale || busy) return;
    fail('');
    change(next);
  }
  async function update(item: Entry, data: Fields) {
    if (busy || stale) return;
    lock(true);
    fail('');
    let committed = false;
    try {
      await api('changes', {
        username: d.username,
        changes: [
          { id: item.id, kind: item.kind, version: item.version, data },
        ],
      });
      committed = true;
      await saved();
      close();
      haptic('medium');
    } catch (e) {
      warn(committed);
      fail(committed ? 'Сохранено. Обнови данные.' : (e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function refresh() {
    lock(true);
    try {
      await saved();
      fail('');
      warn(false);
      close();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function pick(s: Stage) {
    if (stageOf(t) === s) return close();
    void update(row, moveTask(t, s));
  }
  const warning = error && (
    <div role="alert" class="wk-error">
      {error}
      {stale && (
        <button disabled={busy} onClick={refresh}>
          Обновить
        </button>
      )}
    </div>
  );
  return (
    <Sheet title={subject ? 'Работа' : 'Задача'} close={closed} back>
      <div class="wk-card">
        <article class="wk-cover">
          <Folio />
          <small>
            {subject?.short || words[String(t.category)] || 'Задача'}
          </small>
          <h3>{String(t.title)}</h3>
          <div class="wk-date" data-late={!t.done && due < d.today}>
            <Icon name="calendar" size={16} />
            {t.done
              ? 'Срок · ' + displayDay(due, d.today)
              : deadline(due, d.today)}
          </div>
          {(!!owner || !!link) && (
            <footer>
              {!!owner && (
                <span>
                  <Icon name="chalkboard-teacher" size={17} />
                  {String(owner)}
                </span>
              )}
              {!!link && (
                <span>
                  <Icon name="clock" size={16} />
                  {displayDay(link.day, d.today)} · {link.start}
                </span>
              )}
            </footer>
          )}
        </article>
        <div class="wk-actions">
          <button
            class="wk-status"
            disabled={stale || busy}
            onClick={() => open('stage')}
            aria-label="Изменить статус работы"
          >
            <StepTitle row={row} />
            <Icon name="caret-down" size={15} />
          </button>
          <button disabled={stale || busy} onClick={() => open('edit')}>
            <Icon name="pencil-simple" size={17} />
            Изменить
          </button>
        </div>
        {!view && warning}
        {subject && (
          <section class="wk-result">
            {grade ? (
              <>
                <button
                  class="wk-current"
                  disabled={stale || busy}
                  onClick={() => open('grade')}
                >
                  <b key={grade.version} data-score={grade.data.grade}>
                    {String(grade.data.grade)}
                  </b>
                  <span>
                    <small>
                      Оценка · {displayDay(String(grade.data.date), d.today)}
                    </small>
                    <strong>{String(grade.data.title)}</strong>
                  </span>
                  <em>Исправить</em>
                  <Icon name="caret-right" size={14} />
                </button>
                <Trail data={grade.data} today={d.today} />
              </>
            ) : (
              <div class="wk-grading">
                <button
                  class="wk-primary"
                  disabled={stale || busy}
                  onClick={() => open('grade')}
                >
                  <Icon name="plus" size={17} />
                  Добавить оценку
                </button>
                {candidates.length > 0 && (
                  <button disabled={stale || busy} onClick={() => open('link')}>
                    Связать с оценкой из журнала
                    <Icon name="caret-right" size={14} />
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        <section class="wk-memo">
          <button
            onClick={() => open('edit')}
            disabled={stale || busy}
            aria-label="Изменить заметку"
          >
            <Icon name="notepad" size={19} />
            <span>Заметка</span>
            <Icon name={t.note ? 'pencil-simple' : 'plus'} size={17} />
          </button>
          {t.note ? (
            <p>{String(t.note)}</p>
          ) : (
            <small>Что доделать, что взять на защиту</small>
          )}
          {typeof t.link === 'string' && /^https?:\/\//i.test(t.link) && (
            <a href={t.link} target="_blank" rel="noopener noreferrer">
              {t.link}
            </a>
          )}
        </section>
        <Files task={row.id} />
      </div>
      {(view === 'edit' || view === 'grade') && (
        <Form
          key={view}
          kind={view === 'edit' ? 'task' : 'grade'}
          desk={d}
          entry={view === 'edit' ? row : grade}
          initial={view === 'grade' ? workGradeData(row, d.today) : undefined}
          closed={close}
          saved={saved}
        />
      )}
      {view === 'stage' && (
        <Sheet title="Статус работы" close={close} allowClose={() => !busy}>
          <div class="pw-change">
            <b>{String(t.title)}</b>
            <StepOptions
              value={stageOf(t)}
              choose={pick}
              disabled={blocked}
              busy={busy || stale}
            />
            {blocked && <p>Перед сдачей заверши предыдущую задачу.</p>}
            {warning}
          </div>
        </Sheet>
      )}
      {view === 'link' && (
        <Sheet title="Оценка из журнала" close={close} allowClose={() => !busy}>
          <p class="wk-explain">
            Выбери оценку за «{String(t.title)}». Она останется в журнале в
            одном экземпляре.
          </p>
          {warning}
          <div class="lh-items">
            {candidates.map((r) => (
              <button
                disabled={busy || stale}
                key={r.id}
                onClick={() => update(r, { ...r.data, work: row.id })}
              >
                <strong data-grade={r.data.grade}>
                  {String(r.data.grade)}
                </strong>
                <span>
                  <b>{String(r.data.title)}</b>
                  <small>{displayDay(String(r.data.date), d.today)}</small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}
