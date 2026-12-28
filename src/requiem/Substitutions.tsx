import { Icon } from '../ui/Icon';
import type { Desk, Substitution } from './client';
import { Sheet } from './Sheet';
import { roomLabel } from './DayLine';
import './substitutions.css';

function count(n: number, forms: string[]) {
  return n ? n + ' ' + forms[n === 1 ? 0 : n < 5 ? 1 : 2] : '';
}

export function changeLabel(change: Substitution) {
  return !change.subject ? 'Отмена' : !change.previous ? 'Добавлен' : 'Замена';
}

export function ChangeNote({ d, change }: { d: Desk; change: Substitution }) {
  const title = change.previous && d.subjects[change.previous]?.short;
  return (
    <div class="ptk-note">
      <Icon name="swap" size={17} />
      {!title
        ? 'Дополнительный урок'
        : change.previous === change.subject
          ? 'Замена по тому же предмету'
          : 'Вместо «' + title + '»'}
    </div>
  );
}

export function Substitutions({
  d,
  open,
  toggle,
}: {
  d: Desk;
  open: boolean;
  toggle: (value: boolean) => void;
}) {
  const data = d.substitutions;
  if (!data?.changes.length) return null;
  const cancelled = data.changes.filter((c) => !c.subject).length;
  const extra = data.changes.filter((c) => !c.previous).length;
  const summary = [
    count(data.changes.length - cancelled - extra, [
      'замена',
      'замены',
      'замен',
    ]),
    count(cancelled, ['отмена', 'отмены', 'отмен']),
    extra ? '+' + extra + ' доп.' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <button
        class="ptk-banner"
        aria-haspopup="dialog"
        onClick={() => toggle(true)}
      >
        <Icon name="swap" size={20} />
        <strong>{summary}</strong>
        <Icon name="caret-right" size={16} />
      </button>
      {data.reminder && (
        <aside class="ptk-reminder">
          <Icon name="bell" size={18} />
          <div>
            <strong>
              После занятий
              {d.lessons.length > 0 && ' · ' + d.lessons.at(-1)?.end}
            </strong>
            <div>{data.reminder}</div>
          </div>
        </aside>
      )}
      {open && <ChangesSheet d={d} close={() => toggle(false)} />}
    </>
  );
}

export function ChangesSheet({ d, close }: { d: Desk; close: () => void }) {
  const data = d.substitutions;
  if (!data?.changes.length) return null;
  const date = new Date(d.date + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Moscow',
  });
  return (
    <Sheet title={'Замены · ' + date} close={close}>
      <div class="ptk-sheet">
        {data.changes.map((change) => {
          const lesson = d.lessons.find((l) => l.start === change.start);
          const old = change.previous && d.subjects[change.previous]?.short;
          return (
            <div key={change.start} class="ptk-row">
              <time>
                {change.start}
                <small>{change.number}-й урок</small>
              </time>
              <div>
                <div class="ptk-diff">
                  {old && change.previous !== change.subject && (
                    <>
                      <span>{old}</span>
                      <Icon name="arrow-right" size={15} />
                    </>
                  )}
                  <strong>{lesson?.title ?? 'Отмена'}</strong>
                  {(!old || change.previous === change.subject) && (
                    <em>{changeLabel(change)}</em>
                  )}
                </div>
                {lesson && (
                  <small>
                    {[lesson.teacher, roomLabel(lesson.room)]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </div>
            </div>
          );
        })}
        <footer>
          {data.url ? (
            <a href={data.url} target="_blank" rel="noopener noreferrer">
              Лист ПТК <Icon name="arrow-square-out" size={15} />
            </a>
          ) : (
            <small>Лист замен от куратора</small>
          )}
          <small>
            Обновлено{' '}
            {new Date(data.updated).toLocaleString('ru-RU', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Europe/Moscow',
            })}{' '}
            мск
          </small>
        </footer>
      </div>
    </Sheet>
  );
}
