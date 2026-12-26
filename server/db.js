import { AsyncLocalStorage } from 'node:async_hooks';
import { DATABASE_URL } from './config.js';
import { SCHEMA, SCHEMA_VERSION } from './schema.js';

const WRITE_LOCK = 720391;
const INT8 = 20;

/** Live: Supabase Postgres. */
async function openPostgres(url) {
  const { default: pg } = await import('pg');
  const parsed = new URL(url);
  const local = ['localhost', '127.0.0.1'].includes(parsed.hostname);
  parsed.searchParams.delete('sslmode');
  const pool = new pg.Pool({
    connectionString: parsed.toString(),
    // Encrypted. Supabase signs with its own authority, so the chain can't be checked by default.
    ssl: local ? false : { rejectUnauthorized: false },
    max: 4,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    types: { getTypeParser: (oid, format) => (oid === INT8 ? Number : pg.types.getTypeParser(oid, format)) },
  });
  pool.on('error', () => {}); // a dropped idle connection is replaced on the next query
  return {
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    async transaction(fn) {
      const client = await pool.connect();
      let broken;
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (s, p) => client.query(s, p), exec: (s) => client.query(s) });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch((e) => (broken = e));
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

/** Development and tests: the same Postgres engine, embedded, with nothing to install. */
async function openEmbedded(dir) {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(dir, { parsers: { [INT8]: Number } });
  const wrap = (c) => ({
    query: async (sql, params) => {
      const r = await c.query(sql, params);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    },
    exec: (sql) => c.exec(sql),
  });
  return {
    ...wrap(lite),
    transaction: (fn) => lite.transaction((tx) => fn(wrap(tx))),
    close: () => lite.close(),
  };
}

let driver;
function connect() {
  driver ??= DATABASE_URL ? openPostgres(DATABASE_URL) : openEmbedded(process.env.ADNEXA_DATA_DIR || './data');
  return driver;
}

const activeTx = new AsyncLocalStorage();
const connection = async () => activeTx.getStore() || (await connect());

export const db = {
  /** Queries use ? placeholders; they always travel as parameters, never as text. */
  prepare(sql) {
    let n = 0;
    const text = sql.replace(/\?/g, () => `$${++n}`);
    const run = async (params) => (await connection()).query(text, params.map((p) => (p === undefined ? null : p)));
    return {
      get: async (...params) => (await run(params)).rows[0],
      all: async (...params) => (await run(params)).rows,
      run: async (...params) => ({ changes: (await run(params)).rowCount }),
    };
  },
  exec: async (sql) => (await connection()).exec(sql),
  close: async () => {
    if (driver) await (await driver).close();
    driver = undefined;
  },
};

/**
 * All or nothing. Writers take turns, which keeps invoice numbers gapless and stops
 * the same payment being recorded twice. Nested calls join the outer transaction.
 */
export async function withTransaction(fn) {
  if (activeTx.getStore()) return fn();
  return (await connect()).transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK]);
    return activeTx.run(tx, fn);
  });
}

/** Creates or updates the tables. Does nothing when they are already current. */
export async function initDatabase() {
  const current = async () => {
    const { t } = await db.prepare("SELECT to_regclass('app_meta') AS t").get();
    if (!t) return null;
    return (await db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").get())?.value;
  };
  if ((await current()) === SCHEMA_VERSION) return;
  await withTransaction(async () => {
    if ((await current()) === SCHEMA_VERSION) return;
    await db.exec(SCHEMA);
    await db
      .prepare(
        `INSERT INTO app_meta (key, value) VALUES ('schema_version', ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      )
      .run(SCHEMA_VERSION);
  });
}
