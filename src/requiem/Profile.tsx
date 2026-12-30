import { useSwipe } from '../ui/swipe';
import { Nightscape } from './Nightscape';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, type Identity } from './client';
import { Sheet } from './Sheet';
import { Password } from './Password';
import './profile.css';

const covers = {
  twilight: { label: 'Сумерки', light: 'dusk' },
  aurora: { label: 'Сияние', light: 'night' },
  dawn: { label: 'Рассвет', light: 'dawn' },
} as const;
type Cover = keyof typeof covers;
export type Person = {
  cover?: Cover;
  username: string;
  nickname: string;
  bio: string;
  avatar: string | null;
};
type AccountProfile = Person & { version: number };
export function Avatar({ person: p }: { person: Omit<Person, 'bio'> }) {
  const name = p.nickname || p.username;
  return (
    <span
      class="pf-avatar"
      aria-hidden="true"
      style={{ '--tone': ((name.codePointAt(0) ?? 0) * 73) % 360 }}
    >
      {p.avatar ? (
        <img alt="" src={'/api/profile/avatar/' + p.avatar} />
      ) : (
        Array.from(name)[0]?.toUpperCase()
      )}
    </span>
  );
}

export function ProfileCard({
  person: p,
  children,
}: {
  person: Person;
  children?: ComponentChildren;
}) {
  return (
    <div class="pf-card">
      <Nightscape light={covers[p.cover ?? 'twilight'].light} feature="cover" />
      <span class="ny-light" aria-hidden="true" />
      <div class="pf-orbit">
        <Avatar person={p} />
      </div>
      <h2 dir="auto">{p.nickname || p.username}</h2>
      <span class="pf-tag">@{p.username}</span>
      {p.bio && <p dir="auto">{p.bio}</p>}
      {children}
    </div>
  );
}

function EditProfile({
  profile,
  done,
  close,
}: {
  profile: AccountProfile;
  done: (p: AccountProfile) => void;
  close: () => void;
}) {
  const [cover, pick] = useState<Cover>(profile.cover ?? 'twilight');
  const [nick, name] = useState(profile.nickname),
    [bio, describe] = useState(profile.bio);
  const [busy, work] = useState(false),
    [error, fail] = useState('');
  const [image, show] = useState<ImageBitmap | null>(null),
    [removed, remove] = useState(false);
  const [scale, zoom] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const offset = useRef({ x: 0, y: 0 }),
    drag = useRef<{ x: number; y: number; id: number } | null>(null);
  useEffect(() => () => image?.close(), [image]);
  function draw() {
    if (!image || !canvas.current) return;
    const ctx = canvas.current.getContext('2d')!;
    const ratio = (256 * scale) / Math.min(image.width, image.height);
    const w = image.width * ratio,
      h = image.height * ratio;
    const pos = offset.current;
    pos.x = Math.max(128 - w / 2, Math.min(w / 2 - 128, pos.x));
    pos.y = Math.max(128 - h / 2, Math.min(h / 2 - 128, pos.y));
    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(image, 128 - w / 2 + pos.x, 128 - h / 2 + pos.y, w, h);
  }
  useLayoutEffect(draw, [image, scale]);
  async function choose(file: File) {
    fail('');
    work(true);
    try {
      if (
        file.size > 15 * 1024 * 1024 ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
      )
        throw Error();
      const bitmap = await createImageBitmap(file);
      offset.current = { x: 0, y: 0 };
      zoom(1);
      show(bitmap);
      remove(false);
    } catch {
      fail('Выбери фото JPG, PNG или WebP до 15 МБ.');
    } finally {
      work(false);
    }
  }
  async function save() {
    if (busy) return;
    fail('');
    work(true);
    try {
      let pixels: string | null = removed ? '' : null;
      if (image && canvas.current) {
        const rgba = canvas.current
          .getContext('2d')!
          .getImageData(0, 0, 256, 256).data;
        let raw = '';
        for (let i = 0; i < rgba.length; i += 8192)
          raw += String.fromCharCode(...rgba.subarray(i, i + 8192));
        pixels = btoa(raw);
      }
      const data = await api<AccountProfile>('profile', {
        username: profile.username,
        version: profile.version,
        cover,
        nickname: nick.trim(),
        bio: bio.trim(),
        pixels,
      });
      done(data);
    } catch (e) {
      fail((e as Error).message);
      work(false);
    }
  }
  return (
    <Sheet
      title="Редактировать профиль"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        class="pf-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div class="pf-photo">
          {image ? (
            <>
              <canvas
                aria-label="Перемещай фото для кадрирования"
                width={256}
                height={256}
                ref={canvas}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                  };
                }}
                onPointerMove={(e) => {
                  const prev = drag.current;
                  if (!prev || prev.id !== e.pointerId) return;
                  const ratio = 256 / e.currentTarget.clientWidth;
                  offset.current.x += (e.clientX - prev.x) * ratio;
                  offset.current.y += (e.clientY - prev.y) * ratio;
                  prev.x = e.clientX;
                  prev.y = e.clientY;
                  draw();
                }}
                onLostPointerCapture={() => (drag.current = null)}
              />
              <input
                type="range"
                min="1"
                max="3"
                step=".05"
                aria-label="Масштаб фото"
                value={scale}
                onInput={(e) => zoom(Number(e.currentTarget.value))}
              />
            </>
          ) : (
            <Avatar
              person={{
                ...profile,
                nickname: nick,
                avatar: removed ? null : profile.avatar,
              }}
            />
          )}
          <div>
            <label class="pf-upload">
              Выбрать фото
              <input
                disabled={busy}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (f) void choose(f);
                }}
              />
            </label>
            {(image || (profile.avatar && !removed)) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  show(null);
                  remove(true);
                }}
              >
                Убрать фото
              </button>
            )}
          </div>
        </div>
        <div class="v7-covers" role="group" aria-label="Обложка">
          {(Object.keys(covers) as Cover[]).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={cover === k}
              onClick={() => pick(k)}
            >
              <Nightscape feature="cover" light={covers[k].light} mini />
              {covers[k].label}
            </button>
          ))}
        </div>
        <label>
          Ник
          <input
            maxLength={32}
            placeholder={profile.username}
            value={nick}
            onInput={(e) => name(e.currentTarget.value)}
          />
        </label>
        <small>@{profile.username} · Тег совпадает с логином</small>
        <label>
          О себе
          <textarea
            rows={3}
            maxLength={160}
            placeholder="Пара слов о себе"
            value={bio}
            onInput={(e) => describe(e.currentTarget.value)}
          />
        </label>
        <small>
          Участники чата видят фото, обложку, ник, тег и описание. {bio.length}
          /160
        </small>
        {error && <p role="alert">{error}</p>}
        <button type="submit" class="primary" disabled={busy}>
          {busy ? 'Подожди…' : 'Сохранить профиль'}
        </button>
      </form>
    </Sheet>
  );
}

export function Profile({
  u,
  children,
  practice,
  summary,
  logout,
  busy,
  navigate,
  back,
  backLabel,
}: {
  u: Identity;
  practice?: ComponentChildren;
  summary?: ComponentChildren;
  children: ComponentChildren;
  logout: () => void;
  busy: boolean;
  back: () => void;
  backLabel: string;
  navigate: (page: string) => void;
}) {
  const swipeBack = useSwipe(back, true);
  const [profile, set] = useState<AccountProfile | null>(null),
    [error, fail] = useState(''),
    [attempt, retry] = useState(0);
  const [panel, open] = useState<
    'edit' | 'password' | 'logout' | 'data' | null
  >(null);
  useEffect(() => {
    const controller = new AbortController();
    fail('');
    api<AccountProfile>('profile', undefined, controller.signal)
      .then((p) => {
        if (controller.signal.aborted) return;
        if (p.username !== u.username) {
          window.dispatchEvent(new Event('session-ended'));
          return;
        }
        set(p);
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [attempt, u.username]);
  return (
    <section class="pf-page">
      <div class="pf-title" {...swipeBack}>
        <button class="ny-up" aria-label={backLabel} onClick={back}>
          <Icon name="caret-left" size={19} />
        </button>
        <h1>Профиль</h1>
        <button
          aria-label="Настройки приложения"
          onClick={() => navigate('workshop')}
        >
          <Icon name="gear" />
        </button>
      </div>
      <div class="ny-personal">
        {profile ? (
          <ProfileCard person={profile}>
            <button class="pf-edit" onClick={() => open('edit')}>
              <Icon name="pencil-simple" size={18} />
              Редактировать
            </button>
          </ProfileCard>
        ) : error ? (
          <p role="alert">
            {error}{' '}
            <button onClick={() => retry(attempt + 1)}>Повторить</button>
          </p>
        ) : (
          <p>Загружаем профиль…</p>
        )}
        <nav class="v7-personal" aria-label="Быстрый доступ">
          <button onClick={() => navigate('tasks')}>
            <Icon name="check-square" size={21} />
            Задачи
          </button>
          <button onClick={() => navigate('room/saved')}>
            <Icon name="book-bookmark" size={21} />
            Закладки
          </button>
          <button onClick={() => navigate('oracle')}>
            <Icon name="bell" size={21} />
            Уведомления
          </button>
        </nav>
        {summary}
        {practice}
      </div>
      <div class="ny-account">
        <h3>
          Аккаунт ·{' '}
          {
            { Owner: 'Владелец', Admin: 'Администратор', Member: 'Участник' }[
              u.role
            ]
          }
        </h3>
        <div class="pf-list">
          {!summary && (
            <button onClick={() => navigate('achievements')}>
              <Icon name="confetti" /> Достижения <Icon name="caret-right" />
            </button>
          )}
          <button onClick={() => open('password')}>
            <Icon name="shield" />
            Сменить пароль
            <Icon name="caret-right" />
          </button>
          <button onClick={() => open('data')}>
            <Icon name="tray" />
            Мои данные
            <Icon name="caret-right" />
          </button>
          {panel === 'data' && (
            <Sheet title="Мои данные" close={() => open(null)}>
              {children}
            </Sheet>
          )}
        </div>
        <button class="pf-out" onClick={() => open('logout')}>
          <Icon name="door-open" size={19} />
          Выйти из аккаунта
        </button>
      </div>
      {panel === 'edit' && profile && (
        <EditProfile
          profile={profile}
          close={() => open(null)}
          done={(p) => {
            set(p);
            open(null);
          }}
        />
      )}
      {panel === 'password' && (
        <Sheet title="Безопасность" close={() => open(null)}>
          <Password />
        </Sheet>
      )}
      {panel === 'logout' && (
        <Sheet title="Выйти из NYX?" close={() => open(null)}>
          <p>Для входа понадобится пароль.</p>
          <button class="primary" disabled={busy} onClick={logout}>
            Выйти
          </button>
        </Sheet>
      )}
    </section>
  );
}
