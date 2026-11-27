import { createTestDb } from './testing';
import type { SqlDb } from './types';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const convs = async (db: SqlDb) => (await db.all<{ id: string }>('SELECT id FROM conversations ORDER BY id')).map((r) => r.id);

test('escrita de fora durante uma transação não é desfeita pelo rollback dela', async () => {
  const db = await createTestDb();
  const gate = deferred();
  const tx = db
    .transaction(async (t) => {
      await t.run("INSERT INTO conversations(id,created_at) VALUES('dentro','x')");
      await gate.promise;
      throw new Error('falhou');
    })
    .catch(() => 'rolled back');
  await new Promise((r) => setTimeout(r, 0));
  const outside = db.run("INSERT INTO conversations(id,created_at) VALUES('fora','x')");
  gate.resolve();
  await tx;
  await outside;
  expect(await convs(db)).toEqual(['fora']);
});

test('transações concorrentes são serializadas (a falha de uma não apaga a outra)', async () => {
  const db = await createTestDb();
  const gate = deferred();
  const t1 = db
    .transaction(async (t) => {
      await t.run("INSERT INTO conversations(id,created_at) VALUES('t1','x')");
      await gate.promise;
      throw new Error('falhou');
    })
    .catch(() => null);
  await new Promise((r) => setTimeout(r, 0));
  const t2 = db.transaction(async (t) => {
    await t.run("INSERT INTO conversations(id,created_at) VALUES('t2','x')");
  });
  gate.resolve();
  await t1;
  await t2;
  expect(await convs(db)).toEqual(['t2']);
});

test('transação aninhada pelo tx roda dentro da externa', async () => {
  const db = await createTestDb();
  await db
    .transaction(async (t) => {
      await t.transaction(async (t2) => {
        await t2.run("INSERT INTO conversations(id,created_at) VALUES('n','x')");
      });
      throw new Error('falhou');
    })
    .catch(() => null);
  expect(await convs(db)).toEqual([]);
});
