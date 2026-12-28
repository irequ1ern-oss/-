import type { Change, StudyEvent } from './client';

export type Slot = { start: string; end: string; title: string; room: string };
export type AssistantCard =
  | {
      kind: 'schedule';
      day: string;
      status: string;
      slots: Slot[];
      events: StudyEvent[];
      reminder?: string;
      changed: number[];
      cancelled: number[];
    }
  | {
      kind: 'tasks';
      count: number;
      rows: {
        title: string;
        due: string;
        blocked: boolean;
        minutes?: number;
      }[];
    }
  | {
      kind: 'stats';
      rows: {
        title: string;
        percent: number;
        target: number;
        missed: number;
        unit: string;
      }[];
    };

export type Decision =
  | 'awaiting_confirmation'
  | 'applied'
  | 'declined'
  | 'expired';
export interface Call {
  name: string;
  proposal?: string;
  status?: Decision;
  expires?: number;
  change?: Change;
  title?: string;
  marks?: {
    date: string;
    start: string;
    end: string;
    title: string;
    before: string | null;
    status: string;
  }[];
  card?: AssistantCard;
  plans?: Plan[];
  shortcut?: boolean;
}

type Plan = {
  minutes: number;
  net: number | null;
  end: number | null;
  blocked: string[];
  unknown: string[];
  reasons: string[];
};
type Event =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string }
  | { type: 'error'; detail: string }
  | {
      type: 'complete';
      answer: string;
      tools: Call[];
    };

export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Event> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines)
        if (line.trim()) yield JSON.parse(line) as Event;
      if (done) break;
    }
    if (pending.trim()) throw Error('Сервер прервал передачу ответа');
  } finally {
    reader.releaseLock();
  }
}
