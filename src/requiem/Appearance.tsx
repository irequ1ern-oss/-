import { useState } from 'preact/hooks';
import { api, type Entry, type Fields } from './client';

const themes = {
  classic: ['Вишня', '#b54769', '#181418'],
  forest: ['Хвоя', '#479d83', '#101b18'],
  ocean: ['Океан', '#548bc4', '#121a25'],
  graphite: ['Графит', '#9794a8', '#19191d'],
} as const;
function themeKey(value: unknown): keyof typeof themes {
  return typeof value === 'string' && Object.hasOwn(themes,value) ? value as keyof typeof themes : 'classic';
}
export function colors(data?: Fields) {
  const [,accent,ground]=themes[themeKey(data?.theme)];
  return { '--user-accent': typeof data?.accent==='string' && /^#[\da-f]{6}$/i.test(data.accent) ? data.accent : accent, '--user-ground':ground };
}
export function Appearance({ entry,reload }: {entry?:Entry;reload:()=>Promise<void>}) {
  const [draft,set]=useState<Fields>(()=>({...entry?.data}));
  const [busy,wait]=useState(false), [msg,say]=useState('');
  function change(patch:Fields){set(v=>({...v,...patch}));say('');}
  async function save(){
    wait(true);
    try {
      await api('changes',{changes:[{kind:'workshop',id:'default',version:entry?.version??0,data:draft}]});
      await reload();say('Настройки сохранены');
    } catch(error){say((error as Error).message);}
    finally{wait(false);}
  }
  return <section class="rq-card appearance"><h2>Моё пространство</h2>
    <p>Оформление и предпочтения сохраняются в твоём аккаунте.</p>
    <fieldset disabled={busy}><legend>Цветовая тема</legend><div class="theme-grid">{Object.entries(themes).map(([key,[name,accent]])=>
      <button key={key} type="button" aria-pressed={themeKey(draft.theme)===key} onClick={()=>change({theme:key,accent:''})}><i style={{background:accent}}/>{name}</button>)}</div>
    <label>Свой акцент<input type="color" value={colors(draft)['--user-accent']} onInput={e=>change({accent:e.currentTarget.value})}/></label>
    <div class="theme-preview" style={colors(draft)}>Предпросмотр <strong>Учебный день</strong></div>
    <label>Размер текста<select value={String(draft.text_size??'normal')} onChange={e=>change({text_size:e.currentTarget.value})}><option value="normal">Обычный</option><option value="large">Крупный</option></select></label>
    <label>Период статистики по умолчанию<select value={Number(draft.stats_days??28)} onChange={e=>change({stats_days:Number(e.currentTarget.value)})}>{[7,28,90].map(n=><option value={n}>{n} дней</option>)}</select></label>
    {([['compact','Компактные карточки'],['reduced_motion','Уменьшить движение'],['workload_lab','Сравнивать задачи со свободными окнами']] as const).map(([key,name])=>
      <label class="check" key={key}><input type="checkbox" checked={Boolean(draft[key])} onChange={e=>change({[key]:e.currentTarget.checked})}/>{name}</label>)}
    </fieldset><button class="primary" disabled={busy} onClick={save}>{busy?'Сохранение…':'Сохранить настройки'}</button>
    <span role="status">{msg}</span></section>;
}
