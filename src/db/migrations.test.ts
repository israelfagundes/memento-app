import { migrate } from './migrations';
import { createTestDb } from './testing';

test('cria todas as tabelas e marca user_version=1', async () => {
  const db = await createTestDb();
  const names = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name);
  for (const t of ['notes', 'note_dates', 'note_actions', 'note_people', 'chunks', 'jobs', 'conversations', 'messages', 'proposals'])
    expect(names).toContain(t);
  expect((await db.get<{ user_version: number }>('PRAGMA user_version'))!.user_version).toBe(1);
});

test('migrate é idempotente', async () => {
  const db = await createTestDb();
  await expect(migrate(db)).resolves.toBeUndefined();
});

test('apagar nota apaga filhos (cascade)', async () => {
  const db = await createTestDb();
  await db.run("INSERT INTO notes(id,created_at,updated_at,source,text,status) VALUES('n1','x','x','text','a','ready')");
  await db.run("INSERT INTO note_people(note_id,name) VALUES('n1','Ana')");
  await db.run("DELETE FROM notes WHERE id='n1'");
  expect(await db.all('SELECT * FROM note_people')).toEqual([]);
});

test('transaction faz rollback quando a função lança', async () => {
  const db = await createTestDb();
  await expect(
    db.transaction(async (tx) => {
      await tx.run("INSERT INTO conversations(id,created_at) VALUES('c1','x')");
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect(await db.all('SELECT * FROM conversations')).toEqual([]);
});

test('BLOB volta como Uint8Array', async () => {
  const db = await createTestDb();
  await db.run("INSERT INTO notes(id,created_at,updated_at,source,text,status) VALUES('n1','x','x','text','a','ready')");
  await db.run("INSERT INTO chunks(id,note_id,ord,text,embedding) VALUES('k1','n1',0,'t',?)", [new Uint8Array([1, 2, 3])]);
  const row = await db.get<{ embedding: Uint8Array }>('SELECT embedding FROM chunks');
  expect(row!.embedding).toBeInstanceOf(Uint8Array);
  expect(Array.from(row!.embedding)).toEqual([1, 2, 3]);
});
