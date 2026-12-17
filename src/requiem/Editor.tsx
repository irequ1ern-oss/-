import { DatePicker } from '../ui/DatePicker';
import { Files } from './Resources';
import { useState } from 'preact/hooks';
import {
  api,
  labels,
  titles,
  words,
  type Desk,
  type Entry,
  type Fields,
  type Value,
} from './client';

export function Editor({
  desk,
  kind,
  entry,
  initial,
  closed,
  saved,
}: {
  desk: Desk;
  kind: string;
  entry?: Entry;
  initial?: Fields;
  closed: () => void;
  saved: () => Promise<void>;
}) {
  // A background reload must not silently advance the version under a dirty form.
  const [original] = useState(entry);
  const [versions] = useState(() => new Map(
    desk.records.filter((r) => r.kind === kind).map((r) => [r.id, r.version]),
  ));
  const [newId] = useState(() => crypto.randomUUID());
  const [committed, confirmSave] = useState(false);
  const schema = desk.schemas[kind];
  const models = kind === 'chat_settings' ? desk.ai_models ?? [] : null;
  const defaultModel = models?.[0];
  const [data, set] = useState<Fields>(() =>
    Object.fromEntries(
      Object.entries(schema.properties).map(([k, p]) => [
        k,
        entry?.data[k] ??
          initial?.[k] ??
          (k === 'provider' ? defaultModel?.provider : k === 'model' ? defaultModel?.model : undefined) ??
          (p.anyOf?.some((x) => x.type === 'null')
            ? null
            : (p.default ??
              (p.format === 'date'
                ? desk.date
                : (p.enum?.[0] ?? (p.type === 'boolean' ? false : ''))))),
      ]),
    ),
  );
  const [error, fail] = useState(''),
    [busy, working] = useState(false);
  const setField = (k: string, v: Value) => set((d) => ({ ...d, [k]: v }));
  async function submit() {
    if (busy) return;
    working(true);
    fail('');
    const single = ['travel', 'layout', 'chat_settings', 'workshop'].includes(
      kind,
    );
    const id =
      original?.id ??
      (single
        ? 'default'
        : kind === 'makeup'
          ? String(data.lesson_date) + '.' + String(data.start)
          : kind === 'subject'
          ? String(data.subject)
          : newId);
    let accepted = committed;
    try {
      if (!accepted) {
        await api('changes', {
          username: desk.username,
          changes: [{ kind, id, version: versions.get(id) ?? 0, data }],
        });
        accepted = true;
        confirmSave(true);
      }
      await saved();
      closed();
    } catch (e) {
      fail(accepted ? 'Изменения сохранены. Не удалось обновить данные.' : (e as Error).message);
    } finally {
      working(false);
    }
  }
  return (
    <dialog
      class="rq-modal"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={closed}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2>{titles[kind]}</h2>
          <button type="button" onClick={closed} aria-label="Закрыть">
            ×
          </button>
        </header>
        <fieldset disabled={busy || committed} style={{ display: 'contents' }}>
        {models && (
          models.length ? (
            <label>
              Модель
              <select
                required
                value={String(models.findIndex(m => m.provider === data.provider && m.model === data.model) + 1 || '')}
                onChange={e => {
                  const selected = models[Number(e.currentTarget.value) - 1];
                  if (selected) set(d => ({ ...d, ...selected }));
                }}
              >
                <option value="" disabled>Выбери доступную модель</option>
                {models.map(({provider, model}, i) => (
                  <option key={provider + '/' + model} value={String(i + 1)}>
                    {provider === 'openrouter' && model === 'openrouter/free'
                      ? 'OpenRouter · Free' : provider + ' · ' + model}
                  </option>
                ))}
              </select>
            </label>
          ) : <p role="status">На сервере пока нет доступных моделей.</p>
        )}
        {Object.entries(schema.properties)
          .filter(
            ([k]) => !(models && (k === 'model' || k === 'provider')) && (kind !== 'decision' || ['actual', 'note'].includes(k)) &&
              !(kind === 'subject' && k === 'teacher'),
          )
          .map(([k, p]) => {
            const spec = p.anyOf?.find((x) => x.type !== 'null') ?? p;
            const val = data[k],
              required = schema.required?.includes(k),
              label = labels[k] ?? k;
            const opts =
              k === 'subject'
                ? Object.keys(desk.subjects)
                : k === 'depends'
                  ? desk.records
                      .filter((r) => r.kind === 'task' && r.id !== entry?.id)
                      .map((r) => r.id)
                  : spec.enum;
            if (opts)
              return (
                <label key={k}>
                  {label}
                  <select
                    value={String(val ?? '')}
                    required={required}
                    onChange={(e) => setField(k, e.currentTarget.value)}
                  >
                    {(!spec.enum || required || p.anyOf?.some(x=>x.type === 'null')) && <option value="">Выбрать</option>}
                    {opts.map((v) => (
                      <option key={v} value={v}>
                        {k === 'subject'
                          ? desk.subjects[v].full
                          : k === 'depends'
                            ? String(
                                desk.records.find((r) => r.id === v)?.data
                                  .title,
                              )
                            : (words[v] ?? v)}
                      </option>
                    ))}
                  </select>
                </label>
              );
            if (spec.type === 'boolean')
              return (
                <label class="check" key={k}>
                  <input
                    type="checkbox"
                    checked={!!val}
                    onChange={(e) => setField(k, e.currentTarget.checked)}
                  />
                  {label}
                </label>
              );
            if (spec.format === 'date')
              return (
                <div class="rq-date-field" key={k}>
                  <span>{label}</span>
                  <DatePicker
                    label={label}
                    value={String(val ?? '')}
                    clearable={!required}
                    onChange={(v) => setField(k, v || null)}
                  />
                </div>
              );
            const numeric = ['integer', 'number'].includes(spec.type ?? '');
            if (['text', 'prompt', 'note'].includes(k))
              return (
                <label key={k}>
                  {label}
                  <textarea
                    value={String(val ?? '')}
                    required={required}
                    maxLength={spec.maxLength}
                    onInput={(e) => setField(k, e.currentTarget.value)}
                  />
                </label>
              );
            return (
              <label key={k}>
                {label}
                <input
                  type={
                    numeric
                      ? 'number'
                      : spec.pattern?.includes('2[0-3]')
                        ? 'time'
                        : 'text'
                  }
                  value={String(val ?? '')}
                  step={spec.type === 'number' ? 'any' : undefined}
                  min={spec.minimum}
                  max={spec.maximum}
                  required={required}
                  maxLength={spec.maxLength}
                  onInput={(e) =>
                    setField(
                      k,
                      numeric
                        ? e.currentTarget.value === ''
                          ? null
                          : Number(e.currentTarget.value)
                        : e.currentTarget.value,
                    )
                  }
                />
              </label>
            );
          })}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button class="primary" disabled={busy || models?.length === 0}>
          {committed ? 'Обновить данные' : 'Сохранить'}
        </button>
      </form>
      {kind === 'task' && entry && <Files task={entry.id} />}
    </dialog>
  );
}
