import { useState, useMemo, useId } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { hm } from './client';
import { SearchBox } from './RecordList';
import { searchHistory, historyTabs, whenSent } from './dialogue';
import type { OpenView } from './AssistantCards';
import type { Message, GradesCard, JourneyCard, Call } from './stream';

const short = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const day = (date: string) => short.format(new Date(date)).replace(/\.$/, '');
const status = {
  applied: 'Применено',
  declined: 'Отклонено',
  replaced: 'Заменено',
  expired: 'Срок истёк',
  awaiting_confirmation: 'На проверке',
};

export function History({
  items,
  close,
  jump,
}: {
  items: Message[];
  close: () => void;
  jump: (m: Message) => void;
}) {
  const [query, change] = useState('');
  const [tab, select] = useState<(typeof historyTabs)[number]>('Все');
  const visible = useMemo(
    () => searchHistory(items, query, tab),
    [items, query, tab],
  );
  return (
    <Sheet title="История чата" close={close}>
      <div class="dg-history">
        <SearchBox label="Найти сообщение" value={query} change={change} />
        <nav class="nt-tabs" aria-label="Фильтр истории">
          {historyTabs.map((label) => (
            <button
              key={label}
              aria-pressed={tab === label}
              onClick={() => select(label)}
            >
              {label}
            </button>
          ))}
        </nav>
        <small role="status">
          {query
            ? 'Найдено · ' + visible.length
            : items.length >= 60
              ? 'В поиске последние ' + items.length + ' сообщений'
              : 'Сообщений · ' + visible.length}
        </small>
        {visible.map((m) => {
          const proposal = m.tools.find((t) => t.proposal);
          return (
            <button class="dg-match" key={m.id} onClick={() => jump(m)}>
              <span>
                <time>{whenSent(m.at)}</time>
                {proposal?.status && (
                  <small data-status={proposal.status}>
                    {status[proposal.status]}
                  </small>
                )}
              </span>
              <b>{m.question}</b>
              <span>{m.answer.replaceAll('**', '')}</span>
              <Icon name="caret-right" size={16} />
            </button>
          );
        })}
        {!visible.length && (
          <p>
            {query
              ? 'Попробуй другое слово или сними фильтр.'
              : 'Здесь пока нет сообщений.'}
          </p>
        )}
      </div>
    </Sheet>
  );
}

export function Grades({ card, visit }: { card: GradesCard; visit: OpenView }) {
  return (
    <section class="nc-card dg-grades">
      <div class="nc-eyebrow">
        <Icon name="graduation-cap" size={19} />
        {card.title} · {card.count}
      </div>
      {card.mean != null && (
        <div class="dg-average">
          <strong>{card.mean.toLocaleString('ru-RU')}</strong>
          <span>
            Средний балл<small>Цель · {card.target}</small>
          </span>
        </div>
      )}
      {card.rows.map((r, i) => (
        <div class="dg-item" key={i}>
          <strong data-score={r.score}>{r.score}</strong>
          <span>{r.title}</span>
          <small>{day(r.day)}</small>
        </div>
      ))}
      <button class="nc-visit" onClick={() => visit('records/grades')}>
        Все оценки <Icon name="arrow-right" size={17} />
      </button>
    </section>
  );
}

function Evening() {
  const id = 'horizon' + useId().replace(/\W/g, '');
  return (
    <svg aria-hidden="true" class="dg-night" viewBox="0 0 170 100" fill="none">
      <defs>
        <linearGradient id={id + 'sky'} x2=".2" y2="1">
          <stop stop-color="#aa518b" />
          <stop offset="1" stop-color="#f8a296" />
        </linearGradient>
        <radialGradient id={id + 'moon'}>
          <stop stop-color="#ffe7bc" stop-opacity=".88" />
          <stop offset="1" stop-color="#e57990" stop-opacity="0" />
        </radialGradient>
        <linearGradient id={id + 'lit'} x1=".7" x2=".2" y2="1">
          <stop stop-color="#fff3cd" />
          <stop offset="1" stop-color="#ffab98" />
        </linearGradient>
      </defs>
      <circle cx="115" cy="51" r="66" fill={'url(#' + id + 'moon)'} />
      <circle cx="115" cy="51" r="23" fill={'url(#' + id + 'lit)'} />
      <path
        d="M2 80L55 52L71 60L89 49L102 61L116 56L136 65L170 46V91H2"
        fill={'url(#' + id + 'sky)'}
        opacity=".54"
      />
      <path
        d="M9 85L47 63L64 68L79 59L105 71L126 62L134 64L170 52V95H9"
        fill="#6d364f"
      />
      <path d="M32 89L56 80L82 73L109 77L148 65L170 61V100H32" fill="#371e36" />
      <g stroke="#ffd4c2" stroke-width=".8" opacity=".8">
        <path d="M28 100L170 66M11 96L170 65M69 84L83 87M50 89L64 92M32 93L46 96M90 80L102 82M110 76L120 77M128 72L136 73" />
      </g>
      <path
        d="M47 88V41M41 49H61M42 44H51M87 80V52M83 56H94M152 66V47M149 50H157M41 48Q62 60 90 55Q134 59 155 49"
        stroke="#432039"
        stroke-width="1.5"
      />
      <g class="dg-comet" fill="#fff3d4">
        <path d="M84 14Q84 22 91 23Q84 23 84 32Q83 23 76 23Q83 22 84 14M141 24Q141 29 145 29Q141 30 141 35Q140 30 136 29Q140 29 141 24" />
        <circle cx="60" cy="32" r="1" />
        <circle cx="109" cy="12" r="1" />
        <circle cx="130" cy="19" r="1" />
      </g>
    </svg>
  );
}

export function Journey({
  card: c,
  visit,
}: {
  card: JourneyCard;
  visit: OpenView;
}) {
  const t = c.trip;
  return (
    <section class="nc-card dg-route">
      <div class="dg-banner">
        <Evening />
        <div class="nc-eyebrow">
          <Icon name="clock" size={17} />
          {day(c.day)} ·{' '}
          {c.pair ? 'Пара № ' + c.pair : c.practice ? 'Практика' : 'Домой'}
        </div>
        <strong>{hm(t ? Math.max(c.end, t.leave) : c.end)}</strong>
        <small>
          {t
            ? 'Выход к электричке'
            : c.now
              ? 'Начало расчёта'
              : 'Конец занятий'}
        </small>
      </div>
      {t && (
        <div class="dg-line">
          <div>
            <small>Рейс № {t.number}</small>
            <b>{hm(t.dep)}</b>
          </div>
          <span aria-hidden="true">
            <i />
          </span>
          <div>
            <small>{c.home == null ? 'На станции' : 'Дома ≈'}</small>
            <b>{hm(c.home ?? t.arr)}</b>
          </div>
        </div>
      )}
      {!t && c.home != null && <p>Дома примерно в {hm(c.home)}</p>}
      {t && c.home != null && <small>Прибытие на станцию в {hm(t.arr)}</small>}
      {t && c.home == null && <small>Время от станции до дома не задано</small>}
      {c.skipped > 0 && (
        <div class="dg-impact">
          <div>Пропусков по плану · {c.skipped}</div>
          {!!c.impacts.length && <small>Полный день → ранний уход</small>}
          {c.impacts.map((row) => (
            <div key={row.title} class="dg-change" data-risk={row.below}>
              <span>
                {row.title}
                <small>Цель {row.target}%</small>
              </span>
              <span>
                {row.full.toLocaleString('ru-RU')}%{' '}
                <Icon name="arrow-right" size={14} />{' '}
                <b>{row.after.toLocaleString('ru-RU')}%</b>
              </span>
            </div>
          ))}
        </div>
      )}
      {c.alerts.map((text, i) => (
        <small key={i} class="dg-note">
          {text}
        </small>
      ))}
      <button
        class="nc-visit"
        onClick={() => visit(c.rail && !c.practice ? 'transit' : 'desk', c.day)}
      >
        {c.rail && !c.practice ? 'Открыть дорогу' : 'Открыть день'}
        <Icon name="arrow-right" size={17} />
      </button>
    </section>
  );
}

export function StudyParts({ call }: { call: Call }) {
  return (
    <div class="dg-parts">
      {call.parts?.map((row, i) => (
        <div key={i} class="dg-item">
          <strong data-score={row.grade}>
            {row.grade ?? (
              <Icon
                name={row.done ? 'check-circle' : 'check-square'}
                size={21}
              />
            )}
          </strong>
          <span>
            {row.kind === 'grade' ? row.subject : row.title}
            <small>
              {row.kind === 'grade'
                ? row.title
                : [
                    row.subject,
                    row.done
                      ? row.new
                        ? 'Создать как сданную'
                        : 'Отметить сданной'
                      : row.new
                        ? 'Новая задача'
                        : 'Новый срок',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </small>
          </span>
          <small>
            {row.date ? day(row.date) : row.due ? day(row.due) : ''}
          </small>
        </div>
      ))}
    </div>
  );
}
