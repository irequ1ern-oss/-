import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { Lesson, Desk, Fields } from './client';
import type { Edit } from './Desk';
import { deadline, lessonTasks } from './progress';
import { notesFor } from './entries';
import { StepTitle } from './WorkStatus';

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

export function LessonHub({
  d,
  lesson,
  edit,
  discuss,
}: {
  d: Desk;
  lesson: Lesson;
  edit: Edit;
  discuss?: () => void;
}) {
  const { subject, start } = lesson;
  const info = d.lesson_info?.[start];
  const { impact, messages } =
    info?.subject === subject ? info : { impact: undefined, messages: 0 };
  const key = d.date + '.' + start;
  const stat = d.stats.find((s) => s.subject === subject);
  const grades = d.records
    .filter((r) => r.kind === 'grade' && r.data.subject === subject)
    .sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)));
  const [more, setMore] = useState(false),
    [scores, setScores] = useState(false);
  const [reading, expandNotes] = useState(false);
  const notes = notesFor(d.records, subject, key);
  const currentNotes = notes.filter((r) => r.data.lesson === key).length;
  const works = lessonTasks(d.records, subject, key);
  const add = () => edit('task', undefined, lessonDraft('task', d, lesson));
  const mean = stat?.grades.mean;
  const visible = more ? works : works.slice(0, 2);
  return (
    <div class="pw-lesson">
      <div class="pw-forecast">
        <div>
          <small>Посещаемость</small>
          <strong>{rate(stat?.percent)}</strong>
          {stat && <small>Цель {stat.target}%</small>}
        </div>
        <button
          aria-expanded={scores}
          aria-label="Оценки по предмету"
          onClick={() => setScores(!scores)}
        >
          <span>
            Средний балл
            <Icon name="caret-down" size={14} />
          </span>
          <strong>
            {mean != null
              ? mean.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
              : '—'}
          </strong>
          <span>
            {grades.length ? 'Оценок · ' + grades.length : 'Добавить оценку'}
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
      {scores && (
        <div class="pw-grades">
          {grades.map((g) => (
            <button key={g.id} onClick={() => edit('grade', g.id)}>
              <b>{String(g.data.grade)}</b>
              <span>{String(g.data.title)}</span>
              <small>
                {String(g.data.date).split('-').reverse().join('.')}
              </small>
            </button>
          ))}
          <button
            onClick={() =>
              edit('grade', undefined, lessonDraft('grade', d, lesson))
            }
          >
            <Icon name="plus" size={17} />
            Добавить оценку
          </button>
        </div>
      )}
      <div class="pw-actions">
        {discuss && (
          <button onClick={discuss}>
            <Icon name="users-three" size={20} />
            {messages ? 'Обсуждение' : 'Обсудить'}
            {!!messages && <b>{messages}</b>}
          </button>
        )}
        <button onClick={add}>
          <Icon name="plus" size={18} />
          Задача
        </button>
      </div>
      {subject && (
        <div class="bk-related">
          <div class="bk-duo">
            {notes.length > 0 && (
              <button
                aria-expanded={reading}
                onClick={() => expandNotes(!reading)}
              >
                <Icon name="notepad" size={17} />
                Заметки · {notes.length}
                <Icon name={reading ? 'caret-up' : 'caret-down'} size={13} />
              </button>
            )}
            <button
              onClick={() =>
                edit('note', undefined, lessonDraft('note', d, lesson))
              }
            >
              <Icon name={notes.length ? 'plus' : 'notepad'} size={17} />
              {notes.length ? 'Заметка' : 'Заметка к уроку'}
            </button>
          </div>
          {reading && (
            <div class="bk-open-work">
              {notes.map((n, i) => (
                <button key={n.id} onClick={() => edit('note', n.id)}>
                  <span>{String(n.data.title)}</span>
                  <small>{i < currentNotes ? 'К уроку' : 'По предмету'}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {works.length > 0 && (
        <div class="pw-related">
          <div>
            <strong>Работы по предмету</strong>
            <small>{works.length}</small>
          </div>
          {visible.map((r) => (
            <button key={r.id} onClick={() => edit('task', r.id)}>
              <span>
                <b>{String(r.data.title)}</b>
                <small>
                  {r.data.lesson === key ? 'К этому уроку · ' : ''}
                  {deadline(String(r.data.due), d.today)}
                </small>
              </span>
              <StepTitle row={r} />
              <Icon name="caret-right" size={15} />
            </button>
          ))}
          {works.length > 2 && (
            <button
              class="pw-more"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              {more ? 'Свернуть' : 'Ещё ' + (works.length - 2)}
              <Icon name="caret-down" size={15} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
