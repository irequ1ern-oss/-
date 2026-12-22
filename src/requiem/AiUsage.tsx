import { useEffect, useState } from 'preact/hooks';
import { api } from './client';

type Month = { month: string; tokens: number };
type Usage = Month & { token_limit: number | null; history: Month[] };
const count = new Intl.NumberFormat('ru-RU');
const brief = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 0 });
const monthName = new Intl.DateTimeFormat('ru-RU', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
});
const shortMonth = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' });
const label = (value: string) => monthName.format(new Date(value + '-01T00:00:00Z'));

export function AiUsage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failure, setFailure] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setFailure(false);
    api<Usage>('ai/usage').then(
      (data) => { if (current) setUsage(data); },
      () => { if (current) setFailure(true); },
    );
    return () => { current = false; };
  }, [attempt]);

  if (failure) return <div role="status">
    <p>Статистика ИИ сейчас недоступна.</p>
    <button onClick={() => retry((n) => n + 1)}>Обновить</button>
  </div>;
  if (!usage) return <p role="status">Загружаю статистику…</p>;
  const limit = usage.token_limit;
  const max = Math.max(1, ...usage.history.map((period) => period.tokens));
  return <section class="ny-ai-usage">
    <div class="ny-ai-total">
      <small class="ny-ai-period">{label(usage.month)}</small>
      <strong>{count.format(usage.tokens)} токенов</strong>
      {limit !== null && limit > 0 ? <>
        <meter aria-label="Расход месячного лимита" min={0} max={limit}
          value={Math.min(usage.tokens, limit)} />
        <div class="ny-ai-balance">
          <span>Лимит <b>{count.format(limit)}</b></span>
          <span>Осталось <b>{count.format(Math.max(0, limit - usage.tokens))}</b></span>
        </div>
      </> : <small>{limit === 0 ? 'Доступный лимит: 0 токенов' : 'Месячный лимит не задан'}</small>}
    </div>
    <div class="ny-ai-history">
      <h3>Расход по месяцам</h3>
      <ul class="ny-ai-months" style={{ '--month-count': Math.max(1, usage.history.length) }}>
        {usage.history.map((entry) => <li key={entry.month} data-current={entry.month === usage.month}>
          <div class="ny-ai-column" aria-hidden="true"><i style={{ height: Math.max(2, entry.tokens / max * 100) + '%' }} /></div>
          <b class="ny-ai-month-value" title={count.format(entry.tokens)} aria-label={count.format(entry.tokens) + ' токенов'}>
            {entry.tokens >= 10000 ? brief.format(entry.tokens) : count.format(entry.tokens)}
          </b>
          <time dateTime={entry.month} aria-label={label(entry.month)}>
            {shortMonth.format(new Date(entry.month + '-01T00:00:00Z')).replace('.', '')}
          </time>
        </li>)}
      </ul>
    </div>
    <small class="ny-ai-source">Если провайдер не прислал расход, учитывается оценка.</small>
  </section>;
}
