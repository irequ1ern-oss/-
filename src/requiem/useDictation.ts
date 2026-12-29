import { useEffect, useRef, useState } from 'preact/hooks';

// Some browsers only expose the prefixed interface. Neither constructor is
// assumed to exist, including inside installed web apps.
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Constructor = new () => Recognizer;
const fallback = 'Здесь диктовка недоступна. Попробуй микрофон на клавиатуре.';
const errors: Record<string, string> = {
  'not-allowed':
    'Разреши доступ к микрофону для NYX в настройках браузера и устройства.',
  'service-not-allowed': fallback,
  'language-not-supported':
    'Браузер не поддерживает диктовку на русском. Попробуй микрофон на клавиатуре.',
  'audio-capture':
    'Микрофон недоступен. Проверь, не занят ли он другим приложением.',
  'no-speech': 'Не расслышала. Нажми на микрофон и попробуй ещё раз.',
  network:
    'Не удалось подключиться к распознаванию речи. Проверь интернет или используй микрофон на клавиатуре.',
};
export const messageLimit = 3500;

function release(rec: Recognizer) {
  rec.onspeechstart = rec.onspeechend = null;
  rec.onstart = rec.onresult = rec.onerror = rec.onend = null;
  try {
    rec.abort();
  } catch {
    /* Already disconnected. */
  }
}

export function useDictation(text: string, write: (value: string) => void) {
  const recognizer = useRef<Recognizer | null>(null);
  const [status, setStatus] = useState<
    'starting' | 'listening' | 'stopping' | null
  >(null);
  const [active, speaking] = useState(false);
  const [notice, setNotice] = useState('');
  const [preview, show] = useState('');
  const timer = useRef(0);

  function cancel() {
    clearTimeout(timer.current);
    const rec = recognizer.current;
    recognizer.current = null;
    if (rec) release(rec);
    show('');
    speaking(false);
    setStatus(null);
  }

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) cancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && recognizer.current) cancel();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', cancel);
    window.addEventListener('hashchange', cancel);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', cancel);
      window.removeEventListener('hashchange', cancel);
      window.removeEventListener('keydown', escape);
      clearTimeout(timer.current);
      if (recognizer.current) release(recognizer.current);
      recognizer.current = null;
    };
  }, []);

  function start() {
    if (recognizer.current) return;
    const browser = window as Window & {
      SpeechRecognition?: Constructor;
      webkitSpeechRecognition?: Constructor;
    };
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Speech || !window.isSecureContext) return setNotice(fallback);
    const prefix = text && !/\s$/u.test(text) ? text + ' ' : text;
    if (prefix.length >= messageLimit)
      return setNotice('Сначала сократи сообщение. Максимум 3500 символов.');
    setNotice('');
    let transcript = '';
    try {
      const rec = new Speech();
      recognizer.current = rec;
      rec.lang = 'ru-RU';
      // Keep pauses between independent clauses. The checkmark ends dictation,
      // and the user still reviews the full draft before sending it.
      rec.continuous = true;
      rec.interimResults = true;
      setStatus('starting');
      rec.onstart = () => {
        clearTimeout(timer.current);
        setStatus('listening');
        timer.current = window.setTimeout(stop, 90000);
      };
      rec.onspeechstart = () => speaking(true);
      rec.onspeechend = () => speaking(false);
      rec.onresult = ({ results }) => {
        // Each event contains a fresh snapshot, including revised interim text.
        transcript = Array.from(results, (r) => r[0]?.transcript.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        show(transcript ? prefix + transcript : '');
      };
      function keepDraft() {
        const combined = prefix + transcript;
        write(combined.slice(0, messageLimit).replace(/[\uD800-\uDBFF]$/u, ''));
        if (combined.length > messageLimit)
          setNotice(
            'Достигнут лимит в 3500 символов. Проверь конец сообщения.',
          );
      }
      rec.onerror = ({ error }) => {
        cancel();
        if (
          transcript &&
          ['network', 'no-speech', 'audio-capture'].includes(error)
        ) {
          setNotice(
            'Диктовка прервалась. Распознанный текст остался в черновике, проверь конец.',
          );
          keepDraft();
        } else
          setNotice(errors[error] ?? 'Диктовка прервалась. Попробуй ещё раз.');
      };
      rec.onend = () => {
        cancel();
        if (!transcript) return setNotice(errors['no-speech']);
        keepDraft();
      };
      timer.current = window.setTimeout(() => {
        cancel();
        setNotice('Не удалось запустить микрофон. Проверь разрешения.');
      }, 30000);
      rec.start();
    } catch (e) {
      cancel();
      setNotice(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? errors['not-allowed']
          : fallback,
      );
    }
  }

  function stop() {
    const rec = recognizer.current;
    if (!rec) return;
    clearTimeout(timer.current);
    rec.onstart = null;
    setStatus('stopping');
    // Keep listening for the final correction after the microphone stops.
    timer.current = window.setTimeout(() => rec.onend?.(), 4000);
    try {
      rec.stop();
    } catch {
      rec.onend?.();
    }
  }
  return {
    status,
    active,
    notice,
    clear: () => setNotice(''),
    preview,
    start,
    stop,
    cancel,
  };
}
