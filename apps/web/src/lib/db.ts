import "server-only";
import pg from "pg";
import { env } from "./env";

const globalForPool = globalThis as unknown as { __pgPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!globalForPool.__pgPool) {
    globalForPool.__pgPool = new pg.Pool({ connectionString: env.databaseUrl, max: 10 });
  }
  return globalForPool.__pgPool;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await pool().query<T>(text, params);
  return result.rows;
}

export async function one<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T | undefined> {
  return (await query<T>(text, params))[0];
}
