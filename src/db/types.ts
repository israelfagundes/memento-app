export type SqlParam = string | number | null | Uint8Array;

/** Abstração mínima de SQLite: expo-sqlite no app, better-sqlite3 nos testes. */
export interface SqlDb {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /** `fn` recebe o `tx`: use-o para tudo dentro da transação. */
  transaction<T>(fn: (tx: SqlDb) => Promise<T>): Promise<T>;
}
