import type { SqlDb } from './types';

const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE notes (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('voice','text')),
    audio_path TEXT,
    audio_duration_ms INTEGER,
    text TEXT NOT NULL DEFAULT '',
    title TEXT,
    kind TEXT CHECK (kind IN ('task','idea','reminder','log','other')),
    status TEXT NOT NULL CHECK (status IN ('pending','processing','ready','failed')),
    error TEXT
  );
  CREATE INDEX idx_notes_created_at ON notes(created_at);

  CREATE TABLE note_dates (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT,
    label TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_note_dates_date ON note_dates(date);
  CREATE INDEX idx_note_dates_note ON note_dates(note_id);

  CREATE TABLE note_actions (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    due_date TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT
  );
  CREATE INDEX idx_note_actions_due ON note_actions(due_date);
  CREATE INDEX idx_note_actions_note ON note_actions(note_id);

  CREATE TABLE note_people (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    name TEXT NOT NULL
  );
  CREATE INDEX idx_note_people_note ON note_people(note_id);

  CREATE TABLE chunks (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    ord INTEGER NOT NULL,
    text TEXT NOT NULL,
    embedding BLOB NOT NULL
  );
  CREATE INDEX idx_chunks_note ON chunks(note_id);

  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    step TEXT NOT NULL CHECK (step IN ('transcribe','extract','embed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_run_at TEXT NOT NULL,
    last_error TEXT,
    UNIQUE (note_id, step)
  );
  CREATE INDEX idx_jobs_next ON jobs(next_run_at);

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    title TEXT
  );

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    cited_note_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_messages_conv ON messages(conversation_id, created_at);

  CREATE TABLE proposals (
    id TEXT PRIMARY KEY,
    message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    tool TEXT NOT NULL CHECK (tool IN ('criar_nota','marcar_acao','editar_nota','editar_data')),
    args TEXT NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','confirmed','cancelled','failed')),
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE INDEX idx_proposals_message ON proposals(message_id);
  `,
];

export async function migrate(db: SqlDb): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON');
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.transaction(async (tx) => {
      await tx.exec(MIGRATIONS[v]);
      await tx.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
