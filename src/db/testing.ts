// Só para testes (Node). Nunca importar no app.
import Database from 'better-sqlite3';

import { migrate } from './migrations';
import { serializedDb } from './serialized';
import type { SqlDb, SqlParam } from './types';

function toNode(params: SqlParam[] = []) {
  return params.map((p) => (p instanceof Uint8Array && !Buffer.isBuffer(p) ? Buffer.from(p) : p));
}

function fromNode<T>(row: unknown): T {
  if (row && typeof row === 'object') {
    for (const [k, v] of Object.entries(row)) {
      if (Buffer.isBuffer(v)) (row as Record<string, unknown>)[k] = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    }
  }
  return row as T;
}

export function wrapBetterSqlite(raw: Database.Database): SqlDb {
  return serializedDb({
    async run(sql, params) {
      return { changes: raw.prepare(sql).run(...toNode(params)).changes };
    },
    async all<T>(sql: string, params: SqlParam[]) {
      return raw
        .prepare(sql)
        .all(...toNode(params))
        .map((r) => fromNode<T>(r));
    },
    async get<T>(sql: string, params: SqlParam[]) {
      const stmt = raw.prepare(sql);
      if (!stmt.reader) {
        stmt.run(...toNode(params));
        return null;
      }
      const r = stmt.get(...toNode(params));
      return r === undefined ? null : fromNode<T>(r);
    },
    async exec(sql) {
      raw.exec(sql);
    },
  });
}

export async function createTestDb(): Promise<SqlDb> {
  const db = wrapBetterSqlite(new Database(':memory:'));
  await migrate(db);
  return db;
}
