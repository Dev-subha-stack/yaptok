// Direct PostgreSQL adapter for the encoder RPCs hosted on Neon.
import pg from "pg";

const { Pool } = pg;

const RPC_SQL = {
  claim_encode_job: {
    sql: "select * from public.claim_encode_job($1)",
    args: ({ worker }) => [worker],
    mode: "rows",
  },
  encode_progress: {
    sql: "select public.encode_progress($1, $2) as result",
    args: ({ job_id, pct }) => [job_id, pct],
    mode: "scalar",
  },
  encode_done: {
    sql: "select public.encode_done($1, $2, $3, $4, $5, $6, $7, $8::jsonb) as result",
    args: ({ job_id, duration_s, width, height, hls_key, thumbnail_url, preview_sprite_key, renditions }) => [
      job_id, duration_s, width, height, hls_key, thumbnail_url, preview_sprite_key, JSON.stringify(renditions),
    ],
    mode: "scalar",
  },
  encode_failed: {
    sql: "select public.encode_failed($1, $2, $3) as result",
    args: ({ job_id, error, retry }) => [job_id, error, retry],
    mode: "scalar",
  },
  claim_cleanup: {
    sql: "select * from public.claim_cleanup($1, $2)",
    args: ({ worker, lim = 20 }) => [worker, lim],
    mode: "rows",
  },
  cleanup_done: {
    sql: "select public.cleanup_done($1, $2)",
    args: ({ cleanup_id, deleted }) => [cleanup_id, deleted ?? null],
    mode: "none",
  },
  cleanup_failed: {
    sql: "select public.cleanup_failed($1, $2)",
    args: ({ cleanup_id, error }) => [cleanup_id, error],
    mode: "none",
  },
};

export function createPostgresClient(connectionString) {
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true },
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });

  return {
    async rpc(name, args = {}) {
      const command = RPC_SQL[name];
      if (!command) return { data: null, error: { message: `Unknown worker database operation: ${name}` } };
      try {
        const result = await pool.query(command.sql, command.args(args));
        if (command.mode === "rows") return { data: result.rows, error: null };
        if (command.mode === "scalar") return { data: result.rows[0]?.result ?? null, error: null };
        return { data: null, error: null };
      } catch (error) {
        return { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
      }
    },
    end: () => pool.end(),
  };
}

function rpcError(name, error) {
  return new Error(`${name}: ${error.message ?? "database error"}`);
}

/** The queue interface, backed by a PostgreSQL RPC-compatible client. */
export function createDb(database) {
  return {
    async claim(worker) {
      const { data, error } = await database.rpc("claim_encode_job", { worker });
      if (error) throw rpcError("claim_encode_job", error);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.job_id) return null;
      return {
        jobId: row.job_id,
        videoId: row.video_id,
        ownerId: row.owner_id,
        sourceKey: row.source_key,
        sourceBytes: row.source_bytes === null ? null : Number(row.source_bytes),
        sourceMime: row.source_mime,
        attempt: Number(row.attempt),
        coverAt: row.cover_at === null || row.cover_at === undefined ? null : Number(row.cover_at),
        maxSeconds: row.max_seconds === null || row.max_seconds === undefined ? null : Number(row.max_seconds),
      };
    },

    async progress(jobId, pct) {
      const { data, error } = await database.rpc("encode_progress", { job_id: jobId, pct });
      if (error) throw rpcError("encode_progress", error);
      return data !== false;
    },

    async done(jobId, r) {
      const { error } = await database.rpc("encode_done", {
        job_id: jobId,
        duration_s: r.durationS,
        width: r.width,
        height: r.height,
        hls_key: r.hlsKey,
        thumbnail_url: r.thumbnailUrl,
        preview_sprite_key: r.previewSpriteKey,
        renditions: r.renditions,
      });
      if (error) throw rpcError("encode_done", error);
    },

    async failed(jobId, message, retry = true) {
      const { data, error } = await database.rpc("encode_failed", { job_id: jobId, error: message, retry });
      if (error) throw rpcError("encode_failed", error);
      return data;
    },

    async claimCleanup(worker, lim) {
      const { data, error } = await database.rpc("claim_cleanup", { worker, lim });
      if (error) throw rpcError("claim_cleanup", error);
      return (Array.isArray(data) ? data : []).map((r) => ({ id: r.id, prefix: r.prefix, attempt: Number(r.attempt) }));
    },

    async cleanupDone(id, deleted) {
      const { error } = await database.rpc("cleanup_done", { cleanup_id: id, deleted });
      if (error) throw rpcError("cleanup_done", error);
    },

    async cleanupFailed(id, message) {
      const { error } = await database.rpc("cleanup_failed", { cleanup_id: id, error: message });
      if (error) throw rpcError("cleanup_failed", error);
    },
  };
}
