import "server-only";
import pg from "pg";
import { env } from "./env";

const globalForPool = globalThis as unknown as { __pgPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!globalForPool.__pgPool) {
    globalForPool.__pgPool = new pg.Pool({
      connectionString: env.databaseUrl,
      // Serverless hosts run many small instances, so each should hold only a few connections.
      max: Number(process.env.PG_POOL_MAX) || 10,
      ssl: sslConfig(),
    });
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

/**
 * TLS to the database. Hosted Postgres (Supabase, Neon, RDS) should be verified against the
 * provider's CA certificate: paste it into DATABASE_CA_CERT (PEM). Without it, the connection
 * string's own sslmode setting applies.
 */
function sslConfig(): pg.PoolConfig["ssl"] {
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  return ca ? { ca, rejectUnauthorized: true } : undefined;
}
