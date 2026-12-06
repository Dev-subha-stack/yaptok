import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

declare global {
  var _postgresPool: Pool | undefined;
}

function isExpectedIdleTermination(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err && typeof err.code === "string" ? err.code : "";
  const message = "message" in err && typeof err.message === "string" ? err.message : "";
  if (code === "57P01" || code === "57P02" || code === "57P03") return true;
  if (code === "ECONNRESET" || code === "EPIPE" || code === "ETIMEDOUT") return true;
  return /terminating connection due to administrator command|connection terminated unexpectedly/i.test(message);
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 30000,
      allowExitOnIdle: true,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on("error", (err) => {
      // Cloud SQL Developer edition scales to zero and closes idle sockets with 57P01;
      // pg.Pool automatically evicts the closed client and opens a new one on next query.
      if (isExpectedIdleTermination(err)) return;
      console.error("Unexpected error on idle SQL pool client:", err instanceof Error ? err.message : String(err));
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
