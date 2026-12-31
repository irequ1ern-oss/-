import { displayDay, lessonLink } from './entries';
import { StepOptions } from './WorkStatus';
import { moveTask, stageOf } from './progress';
import { TimeField } from './TimeField';
import { Sheet } from './Sheet';
import { addDays } from '../core/time';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { DatePicker } from '../ui/DatePicker';
import { Files } from './Resources';
import { useState, useLayoutEffect, useRef } from 'preact/hooks';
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
  fixedId,
  initial,
  closed,
  saved,
}: {
  desk: Desk;
  kind: string;
  entry?: Entry;
  fixedId?: string;
  initial?: Fields;
  closed: () => void;
  saved: () => Promise<void>;
}) {
  // A background reload must not silently advance the version under a dirty form.
  const [original] = useState(entry);
  const [versions] = useState(
    () =>
      new Map(
        desk.records
          .filter((r) => r.kind === kind)
          .map((r) => [r.id, r.version]),
      ),
  );
  const [newId] = useState(() => fixedId ?? crypto.randomUUID());
  const [committed, confirmSave] = useState(false);
  const schema = desk.schemas[kind];
  const models = kind === 'chat_settings' ? (desk.ai_models ?? []) : null;
  const defaultModel = models?.[0];
  const [data, set] = useState<Fields>(() =>
    Object.fromEntries(
      Object.entries(schema.properties).map(([k, p]) => [
        k,
        entry?.data[k] ??
          initial?.[k] ??
          (k === 'provider'
            ? defaultModel?.provider
            : k === 'model'
              ? defaultModel?.model
              : undefined) ??
          (p.anyOf?.some((x) => x.type === 'null')
            ? null
            : (p.default ??
              (p.format === 'date'
                ? desk.date
                : (p.enum?.[0] ?? (p.type === 'boolean' ? false : ''))))),
      ]),
    ),
  );
  const [pristine] = useState(data);
  const [discard, ask] = useState(false);
  const resume = useRef<HTMLButtonElement>(null);
  const position = useRef<{
    el: HTMLElement | null;
    scroll: number;
    dialog: HTMLDialogElement;
  } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    if (discard) {
      const dialog = resume.current?.closest('dialog');
      if (dialog) dialog.scrollTop = 0;
      resume.current?.focus({ preventScroll: true });
    } else if (position.current) {
      const { dialog, scroll, el } = position.current;
      dialog.scrollTop = scroll;
      el?.focus({ preventScroll: true });
      position.current = null;
    }
  }, [discard]);
  function allowClose() {
    if (busy) return false;
    if (committed || JSON.stringify(data) === JSON.stringify(pristine))
      return true;
    if (discard) return false;
    const dialog = form.current?.closest('dialog');
    const active = document.activeElement;
    if (dialog)
      position.current = {
        dialog,
        scroll: dialog.scrollTop,
        el:
          active instanceof HTMLElement && dialog.contains(active)
            ? active
            : null,
      };
    ask(true);
    return false;
  }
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
          changes: [
            {
              kind,
              id,
              version: versions.get(id) ?? 0,
              data:
                kind === 'note'
                  ? {
                      ...data,
                      lesson:
                        data.subject ===
                        (original?.data.subject ?? initial?.subject)
                          ? data.lesson || ''
                          : '',
                    }
                  : kind === 'task'
                    ? {
                        ...moveTask(data, stageOf(data)),
                        lesson:
                          data.subject ===
                          (original?.data.subject ?? initial?.subject)
                            ? data.lesson || ''
                            : '',
                      }
                    : data,
            },
          ],
        });
        haptic('medium');
        accepted = true;
        confirmSave(true);
      }
      await saved();
      closed();
    } catch (e) {
      fail(
        accepted
          ? 'Изменения сохранены. Не удалось обновить данные.'
          : (e as Error).message,
      );
    } finally {
      working(false);
    }
  }
  const railChange = kind === 'trip' && !!fixedId?.startsWith('base.');
  const compact = kind === 'task' || kind === 'rule';
  const origin = lessonLink(data.lesson);
  const linked =
    origin &&
    data.subject &&
    data.subject === (original?.data.subject ?? initial?.subject);
  const editingNote = kind === 'note';
  const mainFields =
    kind === 'task'
      ? ['title', 'due', 'subject', 'category']
      : ['title', 'when', 'at', 'lead', 'enabled'];
  const fields = (extra = false) =>
    Object.entries(schema.properties)
      .filter(
        ([k]) =>
          !(railChange && ['date', 'direction', 'number'].includes(k)) &&
          (!compact || mainFields.includes(k) !== extra) &&
          !(models && (k === 'model' || k === 'provider')) &&
          (kind !== 'decision' || ['actual', 'note'].includes(k)) &&
          !(kind === 'subject' && k === 'teacher') &&
          !(kind === 'note' && k === 'lesson') &&
          !(kind === 'task' && ['lesson', 'stage', 'done'].includes(k)),
      )
      .sort(([a], [b]) =>
        compact && !extra ? mainFields.indexOf(a) - mainFields.indexOf(b) : 0,
      )
      .map(([k, p]) => {
        const spec = p.anyOf?.find((x) => x.type !== 'null') ?? p;
        const val = data[k],
          required = schema.required?.includes(k),
          label =
            (kind === 'travel' && desk.personal_rail
              ? (
                  {
                    metro: 'На метро, мин',
                    walk: 'Пешком, мин',
                    last_mile: 'Дом ↔ станция, мин',
                  } as Record<string, string>
                )[k]
              : undefined) ??
            labels[k] ??
            k;
        const opts =
          k === 'subject'
            ? Object.keys(desk.subjects)
            : k === 'depends'
              ? desk.records
                  .filter((r) => r.kind === 'task' && r.id !== entry?.id)
                  .map((r) => r.id)
              : spec.enum;
        if (kind === 'grade' && k === 'grade')
          return (
            <fieldset class="bk-rating" key={k}>
              <legend>Оценка</legend>
              <div>
                {[2, 3, 4, 5].map((n) => (
                  <label key={n} data-score={n}>
                    <input
                      type="radio"
                      name="score"
                      value={n}
                      required
                      checked={val === n}
                      onChange={() => setField(k, n)}
                    />
                    <span>{n}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        if (opts)
          return (
            <label key={k}>
              {label}
              <select
                value={String(val ?? '')}
                required={required}
                onChange={(e) => setField(k, e.currentTarget.value)}
              >
                {(!spec.enum ||
                  required ||
                  p.anyOf?.some((x) => x.type === 'null')) && (
                  <option value="">
                    {k === 'subject' && !required ? 'Без предмета' : 'Выбрать'}
                  </option>
                )}
                {opts.map((v) => (
                  <option key={v} value={v}>
                    {k === 'subject'
                      ? desk.subjects[v].full
                      : k === 'depends'
                        ? String(
                            desk.records.find((r) => r.id === v)?.data.title,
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
              {kind === 'task' && k === 'due' && (
                <div class="nx-dates">
                  {[
                    ['Сегодня', desk.today],
                    ['Завтра', addDays(desk.today, 1)],
                  ].map(([label, day]) => (
                    <button
                      type="button"
                      key={day}
                      aria-pressed={val === day}
                      onClick={() => setField(k, day)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        if (spec.pattern?.includes('2[0-3]'))
          return (
            <label key={k}>
              {label}
              <TimeField
                value={String(val ?? '')}
                required={required}
                onInput={(e) => setField(k, e.currentTarget.value)}
              />
            </label>
          );
        const numeric = ['integer', 'number'].includes(spec.type ?? '');
        if (['text', 'prompt', 'note'].includes(k))
          return (
            <label key={k}>
              {label}
              <textarea
                placeholder={editingNote ? 'Что важно запомнить…' : undefined}
                rows={editingNote ? 6 : 3}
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
              type={numeric ? 'number' : 'text'}
              placeholder={
                kind === 'task' && k === 'title'
                  ? 'Что нужно сделать?'
                  : editingNote && k === 'title'
                    ? 'Заголовок заметки'
                    : editingNote && k === 'link'
                      ? 'https:// или obsidian://'
                      : kind === 'grade' && k === 'title'
                        ? 'Например, защита лабораторной'
                        : undefined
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
      });
  return (
    <Sheet
      title={railChange ? 'Рейс № ' + data.number : titles[kind]}
      close={closed}
      allowClose={allowClose}
    >
      {discard && (
        <div class="ny-discard" role="alert">
          <strong>Закрыть без сохранения?</strong>
          <button ref={resume} type="button" onClick={() => ask(false)}>
            Продолжить
          </button>
          <button type="button" onClick={closed}>
            Не сохранять
          </button>
        </div>
      )}
      <form
        ref={form}
        inert={discard}
        class="nx-editor"
        data-kind={kind}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {(editingNote || kind === 'task') && origin && (
          <div class="bk-origin">
            <Icon name="calendar" size={18} />
            <span>
              {linked
                ? 'К уроку · ' +
                  displayDay(origin.day, desk.today) +
                  ' в ' +
                  origin.start
                : 'При смене предмета связь с уроком снимется'}
            </span>
            {linked && (
              <button
                type="button"
                disabled={busy || committed}
                aria-label="Отвязать от урока"
                onClick={() => setField('lesson', '')}
              >
                <Icon name="x" size={17} />
              </button>
            )}
          </div>
        )}
        {railChange && (
          <div class="v7-private">
            <Icon name="shield-check" size={18} />
            Только на {String(data.date).split('-').reverse().join('.')} ·{' '}
            {data.direction === 'out' ? 'домой' : 'в город'}
          </div>
        )}
        {fixedId?.startsWith('room-') && (
          <div class="v7-private">
            <Icon name="shield-check" size={19} />
            Задачу видишь только ты
          </div>
        )}
        <fieldset disabled={busy || committed} style={{ display: 'contents' }}>
          {models &&
            (models.length ? (
              <label>
                Модель
                <select
                  required
                  value={String(
                    models.findIndex(
                      (m) =>
                        m.provider === data.provider && m.model === data.model,
                    ) + 1 || '',
                  )}
                  onChange={(e) => {
                    const selected = models[Number(e.currentTarget.value) - 1];
                    if (selected) set((d) => ({ ...d, ...selected }));
                  }}
                >
                  <option value="" disabled>
                    Выбери доступную модель
                  </option>
                  {models.map(({ provider, model }, i) => (
                    <option key={provider + '/' + model} value={String(i + 1)}>
                      {provider === 'openrouter' && model === 'openrouter/free'
                        ? 'OpenRouter · Free'
                        : provider + ' · ' + model}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p role="status">На сервере пока нет доступных моделей.</p>
            ))}
          {fields()}
          {kind === 'task' && (
            <div class="pw-field">
              <span>Статус работы</span>
              <StepOptions
                value={stageOf(data)}
                choose={(s) => set((row) => moveTask(row, s))}
                disabled={
                  !!data.depends &&
                  !desk.records.find(
                    (row) => row.kind === 'task' && row.id === data.depends,
                  )?.data.done
                }
              />
            </div>
          )}
          {compact && (
            <details
              class="nx-block"
              onToggle={(e) => {
                if (e.currentTarget.open)
                  e.currentTarget
                    .querySelector('summary')
                    ?.scrollIntoView({ block: 'nearest' });
              }}
            >
              <summary>
                <Icon
                  name={kind === 'task' ? 'clock' : 'moon-stars'}
                  size={19}
                />
                {kind === 'task' ? 'Детали задачи' : 'Условия и тихие часы'}
                <Icon name="caret-down" size={16} />
              </summary>
              <div class="nx-fields">{fields(true)}</div>
            </details>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button
          class="primary"
          type="submit"
          disabled={busy || models?.length === 0}
        >
          {busy ? 'Сохраняю…' : committed ? 'Обновить данные' : 'Сохранить'}
        </button>
      </form>
      {kind === 'task' && entry && <Files task={entry.id} />}
    </Sheet>
  );
}
