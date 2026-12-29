import type { Change, StudyEvent } from './client';

export type Slot = { start: string; end: string; title: string; room: string };
export type JourneyCard = {
  kind: 'journey';
  day: string;
  pair: number | null;
  end: number;
  fullEnd: number | null;
  rail: boolean;
  practice: boolean;
  now: boolean;
  trip: {
    number: string;
    leave: number;
    dep: number;
    arr: number;
    latest: number;
  } | null;
  home: number | null;
  saved: number | null;
  skipped: number;
  impacts: {
    title: string;
    full: number;
    after: number;
    target: number;
    below: boolean;
  }[];
  alerts: string[];
  alarm: boolean;
};
export type GradesCard = {
  kind: 'grades';
  title: string;
  subject?: string;
  count: number;
  mean?: number | null;
  target?: number;
  rows: { day: string; title: string; score: number }[];
};
export type AssistantCard =
  | JourneyCard
  | GradesCard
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
      title?: string;
      subject?: string;
      debts?: boolean;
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
      subject?: string;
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
  | 'replaced'
  | 'expired';
export interface Call {
  name: string;
  count?: number;
  parts?: {
    kind: 'task' | 'grade';
    title: string;
    subject?: string;
    grade?: number;
    date?: string;
    due?: string;
    done?: boolean;
    new?: boolean;
  }[];
  subject?: string;
  beforeDue?: string;
  leave?: string;
  replaces?: string;
  replyTo?: number;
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

export interface Message {
  id: number;
  at?: string;
  question: string;
  answer: string;
  tools: Call[];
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
      id?: number;
      at?: string;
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
