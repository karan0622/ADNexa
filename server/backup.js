import { db, withTransaction } from './db.js';
import { SCHEMA_VERSION, TABLES } from './schema.js';

// Sign-in state is not worth keeping, and uploaded files would make the download too large.
const BACKED_UP = TABLES.filter((t) => !['sessions', 'login_failures', 'app_meta', 'files'].includes(t));

/** Every record in the studio, read at one instant. */
export function exportBackup() {
  return withTransaction(async () => {
    const tables = {};
    for (const table of BACKED_UP) tables[table] = await db.prepare(`SELECT * FROM ${table}`).all();
    return { app: 'adnexa', schema_version: SCHEMA_VERSION, created_at: new Date().toISOString(), tables };
  });
}

/** Replaces every record with the backup's. If anything fails, nothing changes. */
export async function restoreBackup(backup) {
  if (backup?.app !== 'adnexa' || backup.schema_version !== SCHEMA_VERSION) {
    throw new Error('This is not a backup this version of the app can restore.');
  }
  const counts = {};
  await withTransaction(async () => {
    for (const table of [...BACKED_UP].reverse()) await db.prepare(`DELETE FROM ${table}`).run();
    for (const table of BACKED_UP) {
      const known = await db
        .prepare('SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?')
        .all(table);
      const allowed = new Set(known.map((r) => r.c));
      const rows = backup.tables[table] || [];
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => allowed.has(c));
        await db
          .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
          .run(...cols.map((c) => row[c]));
      }
      counts[table] = rows.length;
    }
  });
  return counts;
}
