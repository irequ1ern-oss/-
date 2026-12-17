import { useState } from 'preact/hooks';
import { localDefaults, teacherNames } from './localTeachers';
import type { Desk } from './client';
import { Icon } from '../ui/Icon';

export function TeacherFile({
  desk,
  names,
  onChange,
}: {
  desk: Desk;
  names: Record<string, string>;
  onChange: (data: Record<string, string>) => void;
}) {
  const [error, setError] = useState('');
  const key = 'nyx.teachers.' + desk.username;
  async function load(file?: File) {
    if (!file) return;
    setError('');
    try {
      if (file.size > 200000)
        throw Error('Выбери файл преподавателей до 200 КБ');
      const next = teacherNames(await file.text(), desk.subjects);
      localStorage.setItem(key, JSON.stringify(next));
      onChange(localDefaults(desk.username));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать файл');
    }
  }
  return (
    <div class="na-picker">
      <label class="file">
        <Icon name="chalkboard-teacher" size={18} />
        {Object.keys(names).length
          ? 'Обновить имена из файла'
          : 'Добавить имена из файла'}
        <input
          type="file"
          accept=".md,.txt"
          onChange={(e) => {
            void load(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {Object.keys(names).length > 0 && (
        <button
          aria-label="Убрать имена с устройства"
          onClick={() => {
            localStorage.removeItem(key);
            setError('');
            onChange({});
          }}
        >
          <Icon name="x" size={18} />
        </button>
      )}
      <small>Файл из Obsidian · Имена хранятся на этом устройстве</small>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
