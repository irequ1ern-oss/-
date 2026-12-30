import { useSwipe } from '../ui/swipe';
import { useId, useMemo, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { titles } from './client';
import { Sheet } from './Sheet';
import { tabs, type BookTab, bookKinds, studyKinds, rowsFor } from './entries';
import { SearchBox, RecordList, type CollectionProps } from './RecordList';

export type BookView = { subject: string; query: string; kind: string };

// The spine, paper, starlight and quill use local SVG paints so several
// illustrations can safely coexist during a page transition.
function PaperSky() {
  const id = 'notes' + useId().replace(/\W/g, '');
  const paint = (name: string) => 'url(#' + id + name + ')';
  return (
    <svg class="bk-art" viewBox="0 0 202 142" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'edge'} x2=".8" y2="1">
          <stop stop-color="#f8a69e" />
          <stop offset=".62" stop-color="#a3496a" />
          <stop offset="1" stop-color="#572845" />
        </linearGradient>
        <linearGradient id={id + 'page'} x1="0" x2="1" y1=".9" y2=".1">
          <stop stop-color="#be6b8a" />
          <stop offset=".38" stop-color="#ffced0" />
          <stop offset=".86" stop-color="#ffebce" />
          <stop offset="1" stop-color="#ffc4b9" />
        </linearGradient>
        <linearGradient id={id + 'right'} x1="0" x2=".98" y2=".3">
          <stop stop-color="#ac566d" />
          <stop offset=".24" stop-color="#ffd9cc" />
          <stop offset=".8" stop-color="#eba29f" />
          <stop offset="1" stop-color="#faccb2" />
        </linearGradient>
        <linearGradient id={id + 'quill'} x1=".2" y1=".9" x2=".7" y2="0">
          <stop stop-color="#ffb5a2" />
          <stop offset=".6" stop-color="#ffe2b7" />
          <stop offset="1" stop-color="#fff5df" />
        </linearGradient>
        <radialGradient id={id + 'glow'}>
          <stop stop-color="#ffe0a6" stop-opacity=".85" />
          <stop offset=".22" stop-color="#ffa799" stop-opacity=".55" />
          <stop offset="1" stop-color="#e15b90" stop-opacity="0" />
        </radialGradient>
        <path
          id={id + 'star'}
          d="M0 -6 Q.7 -1 5 0 Q.7 1 0 6 Q-.7 1 -5 0 Q-.7 -1 0 -6"
        />
      </defs>
      <circle cx="102" cy="68" r="87" fill={paint('glow')} opacity=".8" />
      <g fill="none" stroke="#ffd4bc" stroke-width=".58">
        <ellipse
          cx="104"
          cy="79"
          rx="99"
          ry="29"
          transform="rotate(-17 104 79)"
          opacity=".49"
        />
        <ellipse
          cx="105"
          cy="78"
          rx="85"
          ry="34"
          transform="rotate(-37 105 78)"
          opacity=".28"
        />
        <circle cx="110" cy="73" r="58" stroke-dasharray="1 7" opacity=".8" />
      </g>
      {[
        [52, 35, 0.75],
        [73, 23, 0.5],
        [124, 31, 0.6],
        [172, 71, 0.52],
        [29, 84, 0.8],
        [148, 112, 0.57],
        [94, 48, 0.92],
        [183, 44, 0.86],
        [43, 114, 0.45],
      ].map(([x, y, s], i) => (
        <use
          class={i % 3 === 0 ? 'bk-glint' : ''}
          key={x}
          href={'#' + id + 'star'}
          transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}
          fill="#fff3d3"
        />
      ))}
      <g transform="rotate(-10 104 92)">
        <path
          d="M33 95 L58 58 Q83 63 102 73 Q119 57 155 59 L172 101 Q143 101 107 116 L97 117 Q74 104 32 102Z"
          fill="#52203b"
          stroke="#ffafac"
          stroke-width=".9"
        />
        <path
          d="M37 94L59 59 Q84 54 102 72 Q121 56 153 60 L167 96L166 99Q129 99 104 113Q79 99 37 99Z"
          fill={paint('edge')}
          stroke="#ffc2be"
          stroke-width=".8"
        />
        {[0, 2, 4].map((y) => (
          <path
            key={y}
            transform={'translate(0 ' + y + ')'}
            d="M39 92Q77 90 104 107Q132 91 166 94"
            fill="none"
            stroke="#ffc5b0"
            stroke-width=".76"
            opacity=".74"
          />
        ))}
        <path
          d="M42 92L62 55Q88 53 102 71L104 106Q81 89 42 92"
          fill={paint('page')}
          stroke="#ffe8cb"
          stroke-width="1.1"
        />
        <path
          d="M102 71Q130 48 151 55L163 91Q132 90 104 106Z"
          fill={paint('right')}
          stroke="#ffdfc8"
          stroke-width="1.1"
        />
        <path
          d="M102 71L104 106Q92 82 75 78Q86 78 102 71"
          fill="#a94764"
          opacity=".24"
        />
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={
              'M' +
              (67 - i * 2.35) +
              ' ' +
              (63 + i * 5) +
              'q17 0 ' +
              (26 + i) +
              ' 8'
            }
            fill="none"
            stroke="#88425e"
            opacity=".38"
            stroke-width=".85"
          />
        ))}
        <path
          d="M110 101Q125 91 130 91L129 112L124 110L117 117L118 98Z"
          fill="#a3395d"
        />
        <path
          d="M118 98L117 117L124 110L129 112L130 91"
          fill="none"
          stroke="#ffb399"
          stroke-width=".72"
        />
        <path
          d="M117 88 Q129 78 127 85T137 82T144 79"
          fill="none"
          stroke="#9e425d"
          stroke-width="1.1"
        />
      </g>
      <g class="bk-feather">
        <path
          d="M118 78 C118 53 129 36 142 30L140 37Q147 24 171 14Q172 35 167 41L161 44L166 44C159 57 153 58 146 59L151 60Q141 70 122 73Z"
          fill={paint('quill')}
        />
        <path
          d="M167 22 Q156 54 122 73 Q132 54 167 22"
          fill="#cf6880"
          opacity=".75"
        />
        <path
          d="M112 88Q126 58 166 21"
          stroke="#fff4cc"
          stroke-width="1.65"
          fill="none"
          stroke-linecap="round"
        />
        <path
          d="M129 62L134 46 M147 43L151 31 M139 55L153 51 M123 71L137 65"
          stroke="#fff3cf"
          stroke-width="1"
          fill="none"
          opacity=".78"
        />
        <circle cx="113" cy="87" r="17" fill={paint('glow')} />
        <use
          href={'#' + id + 'star'}
          transform="translate(113 87) scale(.8)"
          fill="#fff8db"
        />
      </g>
    </svg>
  );
}

const empty = {
  note: 'Сохрани здесь конспект, ссылку или мысль с пары.',
  grade: 'Добавь первую оценку, чтобы увидеть её в карточке предмета.',
  study:
    'Здесь собираются отработки, обязательные занятия, семестры и записи о преподавателях.',
};
const label = {
  note: 'Новая заметка',
  grade: 'Добавить оценку',
  study: 'Новая запись',
};
const form = {
  note: ['заметка', 'заметки', 'заметок'],
  grade: ['оценка', 'оценки', 'оценок'],
  study: ['запись', 'записи', 'записей'],
};
const quantity = (tab: BookTab, n: number) =>
  n +
  ' ' +
  form[tab][
    n % 100 >= 11 && n % 100 <= 14
      ? 2
      : n % 10 === 1
        ? 0
        : n % 10 >= 2 && n % 10 <= 4
          ? 1
          : 2
  ];

export function Notebook({
  tab,
  view,
  changeTab,
  lesson,
  subject,
  ...props
}: CollectionProps & {
  tab: BookTab;
  view: { current: BookView | null };
  changeTab: (tab: BookTab) => void;
  lesson: (day: string, start: string, subject: string) => void;
  subject: (id: string) => void;
}) {
  const { d, edit } = props;
  const [setup, show] = useState(false);
  const [filters, set] = useState<BookView>(
    () => view.current ?? { query: '', subject: '', kind: '' },
  );
  const update = (values: Partial<BookView>) => {
    view.current = { ...filters, ...values };
    set(view.current);
  };
  const study = tab === 'study';
  const chosen = study ? filters.kind : filters.subject;
  const groups = useMemo(
    () =>
      Object.entries(d.subjects).sort((a, b) =>
        a[1].short.localeCompare(b[1].short, 'ru'),
      ),
    [d.subjects],
  );
  const total = useMemo(() => rowsFor(d, bookKinds(tab)), [d, tab]);
  const list = useMemo(
    () =>
      rowsFor(
        d,
        study && chosen ? [chosen] : bookKinds(tab),
        filters.query,
        study ? '' : chosen,
      ),
    [d, tab, filters.query, chosen, study],
  );
  const add = () =>
    study && !chosen
      ? show(true)
      : edit(
          study ? chosen : tab,
          undefined,
          !study && chosen && chosen !== '-' ? { subject: chosen } : undefined,
        );
  const swipe = useSwipe();
  const clear = () => update({ query: '', subject: '', kind: '' });
  const active = !!(chosen || filters.query.trim());
  return (
    <section class="bk-home" aria-label="Личные записи">
      <nav class="nt-tabs bk-tabs" {...swipe} aria-label="Виды записей">
        {(Object.keys(tabs) as BookTab[]).map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              if (t === tab) return;
              update({
                query: '',
                kind: '',
                subject:
                  study || t === 'study' || filters.subject === '-'
                    ? ''
                    : filters.subject,
              });
              changeTab(t);
            }}
          >
            {tabs[t]}
          </button>
        ))}
      </nav>
      <div class="bk-cover" data-tab={tab}>
        <PaperSky />
        <div key={tab} class="bk-leading">
          <strong>{quantity(tab, total.length)}</strong>
          <button onClick={add}>
            <Icon name="plus" size={18} />
            {label[tab]}
          </button>
        </div>
      </div>
      <div class="bk-controls">
        <SearchBox
          label="Найти запись"
          value={filters.query}
          change={(query) => update({ query })}
        />
        <label class="bk-filter" data-filtered={!!chosen}>
          <span>
            {study
              ? chosen
                ? titles[chosen]
                : 'Все типы'
              : chosen === '-'
                ? 'Без предмета'
                : d.subjects[chosen]?.short || 'Все предметы'}
          </span>
          <Icon name="caret-down" size={15} />
          <select
            aria-label={study ? 'Тип записи' : 'Фильтр по предмету'}
            value={chosen}
            onChange={(e) =>
              update(
                study
                  ? { kind: e.currentTarget.value }
                  : { subject: e.currentTarget.value },
              )
            }
          >
            <option value="">{study ? 'Все типы' : 'Все предметы'}</option>
            {!study && tab === 'note' && (
              <option value="-">Без предмета</option>
            )}
            {study
              ? studyKinds.map((k) => (
                  <option key={k} value={k}>
                    {titles[k]}
                  </option>
                ))
              : groups.map(([id, c]) => (
                  <option key={id} value={id}>
                    {c.full}
                  </option>
                ))}
          </select>
        </label>
      </div>
      {active && (
        <div class="bk-results">
          <span role="status">Найдено · {list.length}</span>
          <button onClick={clear}>
            Сбросить <Icon name="x" size={14} />
          </button>
        </div>
      )}
      {list.length ? (
        <RecordList
          key={tab}
          {...props}
          rows={list}
          lesson={lesson}
          subject={subject}
        />
      ) : (
        <div class="bk-empty" role="status">
          <Icon
            name={
              study ? 'scroll' : tab === 'grade' ? 'graduation-cap' : 'notepad'
            }
            size={34}
          />
          <strong>{active ? 'Ничего не найдено' : 'Здесь пока пусто'}</strong>
          <p>
            {active ? 'Попробуй другой запрос или сбрось фильтры.' : empty[tab]}
          </p>
        </div>
      )}
      {setup && (
        <Sheet title="Новая запись" close={() => show(false)}>
          <div class="bk-create">
            {studyKinds.map((k) => (
              <button
                key={k}
                onClick={() => {
                  show(false);
                  edit(k);
                }}
              >
                <Icon name="plus" size={18} />
                {titles[k]}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </section>
  );
}
