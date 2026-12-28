import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { Desk, Stat } from './client';
import { Sheet } from './Sheet';
import { Forecast } from './Forecast';
import { units } from './AttendanceForecast';
import { attendanceTone } from './studyInsights';
import {
  attendanceProjection,
  currentMargin,
  rankGoals,
} from './attendanceProjection';

const fmt = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const shortDate = (d: string) => fmt.format(new Date(d + 'T12:00Z'));
const losses: Record<string, string> = {
  absent: 'Пропуск',
  partial: 'Часть урока',
  late: 'Опоздание',
  excused: 'Уважительная',
};

function outlook(s: Stat) {
  const safety = s.safety ?? 0;
  if (s.remaining != null && s.total + s.remaining > 0) {
    const plan = attendanceProjection(
      s.attended,
      s.total,
      s.remaining,
      0,
      s.target,
      safety,
    );
    if (!plan.attainable)
      return (
        'До конца семестра максимум ' +
        plan.maximum?.toLocaleString('ru-RU') +
        '%'
      );
    if (!s.remaining) return 'Уроков не осталось · цель достигнута';
    if (!s.target) return 'Цель 0% не ограничивает пропуски';
    return (
      'Посетить · ' +
      plan.required +
      ' из ' +
      s.remaining +
      (s.unit === 'мин' ? ' мин' : ' ур.') +
      ' · запас ' +
      units(plan.available, s)
    );
  }
  const m = currentMargin(s.attended, s.total, s.target, safety);
  switch (m.kind) {
    case 'empty':
      return 'Пока нет отметок';
    case 'unlimited':
      return 'Цель 0% не ограничивает пропуски';
    case 'unreachable':
      return 'С текущими отметками 100% недостижимы';
    case 'recovery':
      return 'До цели · ' + units(m.needed, s) + ' подряд без пропусков';
    case 'reserve':
      return m.available
        ? 'Запас сейчас · ' + units(m.available, s)
        : 'Цель достигнута · без запаса';
  }
}

export function SubjectGoals({
  d,
  edit,
  open,
  show,
  scroll,
  journal,
}: {
  d: Desk;
  edit: (id: string) => void;
  open: 'all' | 'below' | null;
  show: (v: 'all' | 'below' | null) => void;
  scroll?: number;
  journal: (date: string, start: string, top: number) => void;
}) {
  const goals = useMemo(() => rankGoals(d.stats), [d.stats]);
  const below = goals.filter((g) => g.below);
  const [simulation, simulate] = useState<{ subject?: string; top?: number }>();
  const [restored, restore] = useState<number>();
  const only = open === 'below' && below.length > 0;
  if (!goals.length && !d.lessons.length) return null;
  const close = () => {
    show(null);
    restore(undefined);
  };
  const list = only ? below : goals;
  return (
    <>
      <div class="goals-links">
        {goals.length > 0 && (
          <button
            class="goals-trigger"
            aria-haspopup="dialog"
            onClick={() => show('all')}
          >
            <Icon name="flag" size={20} />
            <span>
              Цели по предметам
              <small>
                {below.length
                  ? 'Ниже цели · ' + below.length
                  : goals.some((g) => g.stat.total)
                    ? 'Все в пределах цели'
                    : 'За семестр'}
              </small>
            </span>
            <Icon name="caret-right" size={15} />
          </button>
        )}
        <button
          class="goals-sim"
          aria-haspopup="dialog"
          aria-label="Прогноз посещаемости"
          onClick={() => simulate({})}
        >
          <Icon name="trend-up" size={18} />
          Прогноз
        </button>
      </div>
      {open && !simulation && (
        <Sheet
          title="Цели по предметам"
          scroll={restored ?? scroll}
          close={close}
        >
          <p class="goals-note">
            За семестр к {shortDate(d.today)} · по личным правилам. Запас уже
            учитывает резерв на непредвиденное.
          </p>
          {below.length > 0 && below.length < goals.length && (
            <div
              class="goals-filter"
              role="group"
              aria-label="Какие предметы показать"
            >
              <button aria-pressed={!only} onClick={() => show('all')}>
                Все · {goals.length}
              </button>
              <button aria-pressed={only} onClick={() => show('below')}>
                Ниже цели · {below.length}
              </button>
            </div>
          )}
          <div class="goals-list">
            {list.map(({ stat: s, below }) => {
              const name = d.subjects[s.subject]?.short || s.subject;
              const loss = s.last_loss;
              const rate = s.total ? (100 * s.attended) / s.total : null;
              return (
                <section
                  key={s.subject}
                  class="goal"
                  data-below={below}
                  data-attendance={attendanceTone(rate, s.target)}
                >
                  <button
                    class="goal-open"
                    aria-label={'Прогноз · ' + name}
                    aria-haspopup="dialog"
                    onClick={(e) =>
                      simulate({
                        subject: s.subject,
                        top: e.currentTarget.closest('dialog')?.scrollTop,
                      })
                    }
                  >
                    <span class="goal-title">
                      <strong>{name}</strong>
                      <b>
                        {s.percent == null
                          ? '—'
                          : s.percent.toLocaleString('ru-RU') + '%'}
                      </b>
                      <Icon name="caret-right" size={15} />
                    </span>
                    <span class="goal-scale" aria-hidden="true">
                      <i
                        style={{
                          transform: 'scaleX(' + (rate ?? 0) / 100 + ')',
                        }}
                      />
                      <b style={{ left: s.target + '%' }} />
                    </span>
                    <small>
                      Цель {s.target}%{' '}
                      {s.total > 0 &&
                        ' · зачтено ' +
                          s.attended +
                          ' из ' +
                          s.total +
                          (s.unit === 'мин' ? ' мин' : '')}
                    </small>
                    <span class="goal-next">{outlook(s)}</span>
                  </button>
                  {loss && (
                    <button
                      class="goal-lesson"
                      aria-label={
                        'В журнал · ' +
                        name +
                        ' · ' +
                        shortDate(loss.date) +
                        ' в ' +
                        loss.start
                      }
                      onClick={(e) =>
                        journal(
                          loss.date,
                          loss.start,
                          e.currentTarget.closest('dialog')?.scrollTop ?? 0,
                        )
                      }
                    >
                      <Icon name="calendar-dots" size={17} />
                      <span>
                        {losses[loss.status] ?? 'Урок'} · {shortDate(loss.date)}{' '}
                        в {loss.start}
                      </span>
                      <Icon name="arrow-right" size={17} />
                    </button>
                  )}
                </section>
              );
            })}
          </div>
          <p class="goals-note">
            Если остаток занятий неизвестен, запас показывает, сколько можно
            пропустить подряд, сохранив свою цель. Это расчёт по журналу.
            Правила допуска устанавливает колледж.
          </p>
        </Sheet>
      )}
      {simulation && (
        <Forecast
          d={d}
          initialSubject={simulation.subject}
          standalone={() => {
            restore(simulation.top);
            simulate(undefined);
          }}
          edit={(id) => {
            close();
            edit(id);
          }}
        />
      )}
    </>
  );
}
