export type NoteKind = 'task' | 'idea' | 'reminder' | 'log' | 'other';
export type NoteStatus = 'pending' | 'processing' | 'ready' | 'failed';
export const NOTE_KINDS: NoteKind[] = ['task', 'idea', 'reminder', 'log', 'other'];

export interface Note {
  id: string;
  createdAt: string;
  updatedAt: string;
  source: 'voice' | 'text';
  audioPath: string | null;
  audioDurationMs: number | null;
  text: string;
  title: string | null;
  kind: NoteKind | null;
  status: NoteStatus;
  error: string | null;
}

export interface NoteDate {
  id: string;
  noteId: string;
  date: string;
  time: string | null;
  label: string;
}

export interface NoteAction {
  id: string;
  noteId: string;
  text: string;
  dueDate: string | null;
  done: boolean;
  doneAt: string | null;
}

export interface NoteDetail extends Note {
  dates: NoteDate[];
  actions: NoteAction[];
  people: string[];
}

export interface Extraction {
  title: string;
  kind: NoteKind;
  dates: { date: string; time: string | null; label: string }[];
  actions: { text: string; dueDate: string | null }[];
  people: string[];
}
