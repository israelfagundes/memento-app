import * as SQLite from 'expo-sqlite';

import { migrate } from './migrations';
import { serializedDb } from './serialized';
import type { SqlDb, SqlParam } from './types';

export const DB_NAME = 'memento.db';

export function wrapExpoDb(raw: SQLite.SQLiteDatabase): SqlDb {
  return serializedDb({
    async run(sql: string, params: SqlParam[]) {
      const r = await raw.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T>(sql: string, params: SqlParam[]) => raw.getAllAsync<T>(sql, params),
    get: <T>(sql: string, params: SqlParam[]) => raw.getFirstAsync<T>(sql, params),
    exec: (sql: string) => raw.execAsync(sql),
  });
}

let rawHandle: SQLite.SQLiteDatabase | null = null;
let current: SqlDb | null = null;

export async function openExpoDb(name: string = DB_NAME): Promise<SqlDb> {
  // Reaproveita a conexão (e a fila de operações) já aberta: um segundo wrapper sobre a mesma
  // conexão nativa teria outra fila e as transações se cruzariam (acontece no recarregamento a quente).
  if (current) return current;
  rawHandle = await SQLite.openDatabaseAsync(name);
  current = wrapExpoDb(rawHandle);
  await migrate(current);
  return current;
}

/** Conexão nativa atual (usada pelo backup: serialize/backupDatabaseAsync). */
export function getRawExpoDb(): SQLite.SQLiteDatabase {
  if (!rawHandle) throw new Error('banco não aberto');
  return rawHandle;
}

/** O SqlDb serializado do app (mesma fila de operações das telas e da fila de processamento). */
export function getExpoDb(): SqlDb {
  if (!current) throw new Error('banco não aberto');
  return current;
}
