import { displayDay, lessonLink } from './entries';
import { StepOptions } from './WorkStatus';
import { moveTask, stageOf } from './progress';
import { TimeField } from './TimeField';
import { Sheet } from './Sheet';
import { addDays } from '../core/time';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { DatePicker } from '../ui/DatePicker';
import { WorkCard, Trail } from './WorkCard';
import { gradesByWork } from './progress';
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
  type Change,
} from './client';

export type EditorProps = {
  desk: Desk;
  kind: string;
  entry?: Entry;
  fixedId?: string;
  initial?: Fields;
  closed: () => void;
  saved: () => Promise<void>;
};
export function Editor(props: EditorProps) {
  // A new task stays in its form until the first write finishes, even if a
  // background refresh already contains the server copy.
  const [detail] = useState(
    props.kind === 'task' && !!props.entry && !props.initial?.direct,
  );
  return detail && props.entry ? (
    <WorkCard
      desk={props.desk}
      entry={props.entry}
      closed={props.closed}
      saved={props.saved}
      Form={EditorForm}
    />
  ) : (
    <EditorForm {...props} />
  );
}

function EditorForm({
  desk,
  kind,
  entry,
  fixedId,
  initial,
  closed,
  saved,
}: EditorProps) {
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
      Object.entries(schema.properties)
        .filter(([k]) => kind !== 'grade' || k !== 'previous')
        .map(([k, p]) => [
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
  const [withStatus, applyStatus] = useState(true);
  const [workRows] = useState(() =>
    kind === 'grade' ? desk.records.filter((r) => r.kind === 'task') : [],
  );
  const work = workRows.find(
    (r) => r.id === data.work && r.data.subject === data.subject,
  );
  const desired = data.grade === 2 ? 'revise' : 'submitted';
  const changesMark =
    kind === 'grade' && !!data.grade && data.grade !== original?.data.grade;
  const blocked =
    desired === 'submitted' &&
    !!work?.data.depends &&
    !workRows.find((r) => r.id === work.data.depends)?.data.done;
  const suggest =
    work && changesMark && stageOf(work.data) !== desired && !blocked;
  const otherGrades = kind === 'grade' ? gradesByWork(desk.records) : null;
  const candidates = workRows.filter(
    (r) =>
      r.data.subject === data.subject &&
      !!data.subject &&
      (!otherGrades?.has(r.id) || r.id === original?.data.work),
  );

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
        const changes: Change[] = [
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
        ];
        if (work && suggest && withStatus)
          changes.push({
            kind: 'task',
            id: work.id,
            version: work.version,
            data: moveTask(work.data, desired),
          });
        await api('changes', { username: desk.username, changes });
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
      ? ['title', 'due', 'subject', 'category', 'note']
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
          !(kind === 'grade' && ['work', 'previous'].includes(k)) &&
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
            (kind === 'task' && k === 'note' ? 'Заметка' : labels[k]) ??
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
                      onChange={() =>
                        set((prev) => ({
                          ...prev,
                          grade: n,
                          date:
                            prev.work &&
                            original &&
                            prev.date === original.data.date &&
                            n !== original.data.grade
                              ? desk.today
                              : prev.date,
                        }))
                      }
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
                aria-label={label}
                name={k}
                value={String(val ?? '')}
                required={required}
                disabled={kind === 'grade' && k === 'subject' && !!data.work}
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
                placeholder={
                  editingNote
                    ? 'Что важно запомнить…'
                    : kind === 'task'
                      ? 'Что доделать, что взять на защиту…'
                      : undefined
                }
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
          {kind === 'grade' && work && (
            <div class="wk-attached">
              <Icon name="notepad" size={18} />
              <span>
                <small>Работа</small>
                {String(work.data.title)}
              </span>
              <button
                type="button"
                onClick={() => setField('work', '')}
                aria-label="Отвязать от работы"
              >
                <Icon name="x" size={17} />
              </button>
            </div>
          )}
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
          {kind === 'grade' && !work && !!candidates.length && (
            <label>
              Связать с работой
              <select
                value=""
                onChange={(e) => setField('work', e.currentTarget.value)}
              >
                <option value="">Без привязки</option>
                {candidates.map((r) => (
                  <option key={r.id} value={r.id}>
                    {String(r.data.title)} ·{' '}
                    {displayDay(String(r.data.due), desk.today)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === 'grade' && original && (
            <Trail data={original.data} today={desk.today} />
          )}
          {kind === 'grade' && work && original && changesMark && (
            <small class="wk-explain">
              Старая оценка {String(original.data.grade)} останется в истории. В
              средний балл войдёт {String(data.grade)}.
            </small>
          )}
          {suggest && (
            <label class="check wk-apply">
              <input
                type="checkbox"
                checked={withStatus}
                onChange={(e) => applyStatus(e.currentTarget.checked)}
              />
              {desired === 'revise'
                ? 'Отправить на исправление'
                : 'Отметить работу сданной'}
            </label>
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
    </Sheet>
  );
}
