import * as SQLite from 'expo-sqlite';

import { migrate } from './migrations';
import type { SqlDb, SqlParam } from './types';

export const DB_NAME = 'memento.db';

export function wrapExpoDb(raw: SQLite.SQLiteDatabase): SqlDb {
  let depth = 0;
  return {
    async run(sql, params: SqlParam[] = []) {
      const r = await raw.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T>(sql: string, params: SqlParam[] = []) => raw.getAllAsync<T>(sql, params),
    get: <T>(sql: string, params: SqlParam[] = []) => raw.getFirstAsync<T>(sql, params),
    exec: (sql) => raw.execAsync(sql),
    async transaction(fn) {
      // Transações aninhadas viram parte da externa.
      if (depth > 0) return fn();
      depth++;
      try {
        let out!: Awaited<ReturnType<typeof fn>>;
        await raw.withTransactionAsync(async () => {
          out = await fn();
        });
        return out;
      } finally {
        depth--;
      }
    },
  };
}

let rawHandle: SQLite.SQLiteDatabase | null = null;

export async function openExpoDb(name: string = DB_NAME): Promise<SqlDb> {
  rawHandle = await SQLite.openDatabaseAsync(name);
  const db = wrapExpoDb(rawHandle);
  await migrate(db);
  return db;
}

/** Conexão nativa atual (usada pelo backup: serialize/backupDatabaseAsync). */
export function getRawExpoDb(): SQLite.SQLiteDatabase {
  if (!rawHandle) throw new Error('banco não aberto');
  return rawHandle;
}

/** Fecha a conexão atual (usado antes de substituir o arquivo no import de backup). */
export async function closeExpoDb(): Promise<void> {
  if (rawHandle) {
    await rawHandle.closeAsync();
    rawHandle = null;
  }
}
