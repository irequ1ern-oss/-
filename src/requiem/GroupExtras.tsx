import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { api } from './client';
import type { Card, View } from './Group';

export type Upload = { name: string; content: string };
export type Extra = {
  origin?: Card;
  announcement?: boolean;
  edited?: string;
  file?: { name: string; mime: string; size: number };
  poll?: { options: string[]; counts: number[]; choice: number | null };
};
export type Highlight = {
  id: number;
  text: string;
  topic?: string;
  day?: string;
  poll?: boolean;
  filename?: string;
  announcement?: boolean;
};
const mb = 1024 * 1024;
function readData(raw: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(Error('Не удалось открыть файл.'));
    reader.readAsDataURL(raw);
  });
}
export async function uploadFor(file: File, diary = false): Promise<Upload> {
  if (!file.size) throw Error('Файл пуст.');
  let name = file.name;
  let content: Blob = file;
  if (diary || /\.(png|jpe?g|webp)$/i.test(name)) {
    if (file.size > 20 * mb) throw Error('Выбери фото до 20 МБ.');
    const image = await createImageBitmap(file).catch(() => {
      throw Error('Не удалось открыть фото. Выбери другое.');
    });
    try {
      const scale = Math.min(
        1,
        (diary ? 1280 : 2400) / Math.max(image.width, image.height),
      );
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Не удалось подготовить фото.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = (q: number) =>
        new Promise<Blob>((ok, no) =>
          canvas.toBlob(
            (b) => (b ? ok(b) : no(Error('Не удалось подготовить фото.'))),
            'image/jpeg',
            q,
          ),
        );
      content = await jpeg(diary ? 0.82 : 0.89);
      if (content.size > (diary ? 480000 : 3 * mb)) content = await jpeg(0.68);
      if (diary && content.size > 480000) content = await jpeg(0.48);
      if (diary && content.size > 480000)
        throw Error('Снимок слишком большой. Выбери другое фото.');
      name = name.replace(/\.[^.]+$/, '.jpg');
    } finally {
      image.close();
    }
  } else if (!/\.(pdf|txt)$/i.test(name))
    throw Error('Поддерживаются JPG, PNG, WebP, PDF и TXT.');
  if (content.size > 3 * mb) throw Error('Выбери файл до 3 МБ.');
  return { name: name.slice(-140), content: await readData(content) };
}

export function Media({
  file,
  id,
  ready,
  compact,
}: {
  compact: boolean;
  ready: () => void;
  file: NonNullable<Extra['file']>;
  id: number;
}) {
  const url = '/api/room/file/' + id;
  const photo = file.mime.startsWith('image/');
  const [preview, show] = useState(false),
    [error, fail] = useState(false);
  const line = (
    <a href={url} download={file.name} class="gx-link">
      <Icon name={photo ? 'tray' : 'note'} size={18} />
      <span>{compact ? 'Скачать' : file.name}</span>
      <small>
        {file.size >= mb
          ? (file.size / mb).toFixed(1).replace('.', ',') + ' МБ'
          : Math.ceil(file.size / 1024) + ' КБ'}
      </small>
    </a>
  );
  return (
    <div class="gx-media">
      {photo && (
        <button
          class="gx-photo"
          aria-label="Открыть фотографию"
          onClick={() => show(true)}
        >
          {error ? (
            'Не удалось открыть фото'
          ) : (
            <img
              src={url + '?preview=true'}
              alt={file.name}
              loading="lazy"
              decoding="async"
              onLoad={ready}
              onError={() => fail(true)}
            />
          )}
        </button>
      )}
      {line}
      {preview && (
        <Sheet title="Фотография" close={() => show(false)}>
          <div class="gx-large">
            <img src={url + '?preview=true'} alt={file.name} />
            {line}
          </div>
        </Sheet>
      )}
    </div>
  );
}
export function Vote({
  poll,
  id,
  user,
  update,
  notify,
}: {
  poll: NonNullable<Extra['poll']>;
  id: number;
  user: string;
  update: () => void;
  notify: (m: string) => void;
}) {
  const total = poll.counts.reduce((a, b) => a + b, 0);
  const [busy, lock] = useState(false);
  async function vote(index: number) {
    if (busy) return;
    lock(true);
    try {
      await api('room/vote', {
        username: user,
        id,
        choice: index === poll.choice ? null : index,
      });
      update();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <div class="gx-poll" role="group" aria-label="Голосование">
      {poll.options.map((text, i) => {
        const pct = total ? Math.round((poll.counts[i] * 100) / total) : 0;
        return (
          <button
            key={i}
            aria-pressed={i === poll.choice}
            disabled={busy}
            onClick={() => vote(i)}
          >
            <i style={{ width: pct + '%' }} />
            <Icon
              name={i === poll.choice ? 'check-circle' : 'circle'}
              size={17}
            />
            <span>{text}</span>
            <b>{pct}%</b>
          </button>
        );
      })}
      <small>
        Голосов · {total}{' '}
        {poll.choice !== null ? ' · Можно изменить' : ' · Один вариант'}
      </small>
    </div>
  );
}

export function MakePoll({
  close,
  options,
  attach,
}: {
  close: () => void;
  options: string[] | null;
  attach: (values: string[]) => void;
}) {
  const [rows, set] = useState(options ?? ['', '']);
  const valid = rows.map((x) => x.trim()).filter(Boolean);
  const unique =
    new Set(valid.map((x) => x.toLowerCase())).size === valid.length;
  return (
    <Sheet title="Опрос" close={close}>
      <div class="gx-form">
        <p>Напиши вопрос в сообщении. Участники увидят результаты без имён.</p>
        {rows.map((r, i) => (
          <input
            key={i}
            aria-label={'Вариант ' + (i + 1)}
            maxlength={80}
            placeholder={'Вариант ' + (i + 1)}
            value={r}
            onInput={(e) =>
              set(rows.map((v, k) => (i === k ? e.currentTarget.value : v)))
            }
          />
        ))}
        {rows.length < 6 && (
          <button onClick={() => set([...rows, ''])}>
            <Icon name="plus" size={17} />
            Ещё вариант
          </button>
        )}
        {!unique && <p role="alert">Варианты должны отличаться.</p>}
        <button
          class="primary"
          disabled={!unique || valid.length < 2}
          onClick={() => attach(valid)}
        >
          Прикрепить опрос
        </button>
      </div>
    </Sheet>
  );
}

export function EditMessage({
  post,
  user,
  close,
  saved,
}: {
  post: { id: number; text: string };
  user: string;
  close: () => void;
  saved: () => void;
}) {
  const [text, set] = useState(post.text),
    [busy, lock] = useState(false),
    [error, fail] = useState('');
  async function save() {
    lock(true);
    try {
      await api('room/edit', {
        username: user,
        id: post.id,
        previous: post.text,
        text: text.trim(),
      });
      saved();
    } catch (e) {
      fail((e as Error).message);
      lock(false);
    }
  }
  return (
    <Sheet
      title="Изменить сообщение"
      close={() => {
        if (!busy) close();
      }}
    >
      <div class="gx-form">
        <textarea
          aria-label="Текст сообщения"
          value={text}
          maxlength={2000}
          rows={5}
          disabled={busy}
          onInput={(e) => set(e.currentTarget.value)}
        />
        <p>
          Изменения увидит вся группа. Повторно вызывать NYX нужно новым
          сообщением.
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          class="primary"
          disabled={busy || !text.trim() || text.trim() === post.text}
          onClick={save}
        >
          Сохранить
        </button>
      </div>
    </Sheet>
  );
}

export function Digest({
  highlights,
  close,
  view,
  jump,
}: {
  highlights: Highlight[];
  close: () => void;
  view: (v: View) => void;
  jump: (id: number) => void;
}) {
  return (
    <Sheet title="Важное в группе" close={close}>
      <div class="gx-digest">
        <div>
          {(['announcement', 'poll', 'file'] as const).map((section, i) => (
            <button key={section} onClick={() => view({ section })}>
              <Icon
                name={(['flag', 'list-bullets', 'tray'] as const)[i]}
                size={23}
              />
              {['Объявления', 'Опросы', 'Файлы'][i]}
            </button>
          ))}
        </div>
        {highlights.length ? (
          <>
            <h3>Из непрочитанного</h3>
            {highlights.map((m) => {
              const title = m.announcement
                ? 'Объявление'
                : m.topic === 'assignment'
                  ? 'Сдать до ' + m.day?.split('-').reverse().join('.')
                  : m.poll
                    ? 'Голосование'
                    : m.filename
                      ? 'Вложение'
                      : m.topic === 'lesson'
                        ? 'Занятие'
                        : m.topic === 'question'
                          ? 'Вопрос'
                          : 'В беседе';
              return (
                <button key={m.id} onClick={() => jump(m.id)}>
                  <span>
                    <small>{title}</small>
                    <b dir="auto">{m.text}</b>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              );
            })}
          </>
        ) : (
          <p>
            Новых сообщений нет. Здесь появятся объявления, сроки и вопросы,
            которые ты пропустил.
          </p>
        )}
      </div>
    </Sheet>
  );
}
