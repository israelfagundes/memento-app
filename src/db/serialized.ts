import type { SqlDb, SqlParam } from './types';

/** Operações cruas de uma conexão SQLite, sem nenhuma coordenação. */
export interface RawSql {
  run(sql: string, params: SqlParam[]): Promise<{ changes: number }>;
  all<T>(sql: string, params: SqlParam[]): Promise<T[]>;
  get<T>(sql: string, params: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
}

/**
 * Serializa o acesso a uma conexão única: enquanto uma transação está aberta, qualquer outra
 * operação (ou transação) espera na fila em vez de entrar nela. Dentro da transação, use o `tx`
 * recebido; usar o `db` externo ali dentro travaria (espera a própria transação).
 */
export function serializedDb(raw: RawSql): SqlDb {
  let tail: Promise<unknown> = Promise.resolve();
  const lock = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn, fn);
    tail = p.catch(() => undefined);
    return p;
  };

  const txDb: SqlDb = {
    run: (sql, params = []) => raw.run(sql, params),
    all: <T>(sql: string, params: SqlParam[] = []) => raw.all<T>(sql, params),
    get: <T>(sql: string, params: SqlParam[] = []) => raw.get<T>(sql, params),
    exec: (sql) => raw.exec(sql),
    transaction: (fn) => fn(txDb), // aninhada: parte da transação atual
  };

  return {
    run: (sql, params = []) => lock(() => raw.run(sql, params)),
    all: <T>(sql: string, params: SqlParam[] = []) => lock(() => raw.all<T>(sql, params)),
    get: <T>(sql: string, params: SqlParam[] = []) => lock(() => raw.get<T>(sql, params)),
    exec: (sql) => lock(() => raw.exec(sql)),
    transaction: (fn) =>
      lock(async () => {
        await raw.exec('BEGIN');
        try {
          const out = await fn(txDb);
          await raw.exec('COMMIT');
          return out;
        } catch (e) {
          await raw.exec('ROLLBACK');
          throw e;
        }
      }),
  };
}
