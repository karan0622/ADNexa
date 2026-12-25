import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { db, getDbPath } from './db.js';
import { logEvent } from './logger.js';

export function getBackupsDir() {
  const dir = process.env.ADNEXA_BACKUP_DIR || path.join(path.dirname(getDbPath()), 'backups');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

export function verifySqliteIntegrity(sqlitePath) {
  const testDb = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const res = testDb.prepare('PRAGMA integrity_check').get();
    const ok = res?.integrity_check === 'ok';
    const counts = {
      clients: testDb.prepare('SELECT COUNT(*) AS c FROM clients').get()?.c ?? 0,
      projects: testDb.prepare('SELECT COUNT(*) AS c FROM projects').get()?.c ?? 0,
      invoices: testDb.prepare('SELECT COUNT(*) AS c FROM invoices').get()?.c ?? 0,
      payments: testDb.prepare('SELECT COUNT(*) AS c FROM payments').get()?.c ?? 0,
      expenses: testDb.prepare('SELECT COUNT(*) AS c FROM expenses').get()?.c ?? 0,
    };
    return { ok, detail: res?.integrity_check || 'unknown', counts };
  } finally {
    testDb.close();
  }
}

/**
 * Creates a consistent, verified online SQLite backup using VACUUM INTO
 * (safe while WAL mode is active and concurrent reads/writes occur).
 */
export function createBackup(label = 'auto', maxRetain = 14) {
  const backupsDir = getBackupsDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = String(label || 'auto').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `adnexa-${safeLabel}-${stamp}.db`;
  const destPath = path.join(backupsDir, filename);

  // Escape single quotes in file path for VACUUM INTO literal
  const escaped = destPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  const checksum = sha256File(destPath);
  const integrity = verifySqliteIntegrity(destPath);
  if (!integrity.ok) {
    fs.rmSync(destPath, { force: true });
    throw new Error(`Backup integrity check failed: ${integrity.detail}`);
  }

  const stat = fs.statSync(destPath);
  const meta = {
    filename,
    path: destPath,
    label: safeLabel,
    created_at: new Date().toISOString(),
    size_bytes: stat.size,
    sha256: checksum,
    integrity: integrity.detail,
    counts: integrity.counts,
  };
  fs.writeFileSync(`${destPath}.meta.json`, JSON.stringify(meta, null, 2));

  // Retention pruning
  const all = listBackups();
  if (all.length > maxRetain) {
    for (const old of all.slice(maxRetain)) {
      try {
        fs.rmSync(old.path, { force: true });
        fs.rmSync(`${old.path}.meta.json`, { force: true });
      } catch {
        // ignore prune error
      }
    }
  }

  logEvent('info', 'db_backup_created', { filename, size_bytes: stat.size, sha256: checksum.slice(0, 12) });
  return meta;
}

export function listBackups() {
  const backupsDir = getBackupsDir();
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.db'))
    .sort()
    .reverse();

  return files.map((filename) => {
    const fullPath = path.join(backupsDir, filename);
    const metaPath = `${fullPath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      try {
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch {
        // fallback below
      }
    }
    const stat = fs.statSync(fullPath);
    return {
      filename,
      path: fullPath,
      label: 'manual',
      created_at: stat.mtime.toISOString(),
      size_bytes: stat.size,
      sha256: sha256File(fullPath),
      integrity: 'unverified',
    };
  });
}

export function verifyBackup(filenameOrPath) {
  const fullPath = path.isAbsolute(filenameOrPath)
    ? filenameOrPath
    : path.join(getBackupsDir(), path.basename(filenameOrPath));

  if (!fs.existsSync(fullPath)) {
    throw new Error('Backup file not found.');
  }

  const actualSha = sha256File(fullPath);
  const metaPath = `${fullPath}.meta.json`;
  let expectedSha = null;
  if (fs.existsSync(metaPath)) {
    try {
      expectedSha = JSON.parse(fs.readFileSync(metaPath, 'utf8')).sha256 || null;
    } catch {}
  }

  const checksumMatch = expectedSha ? actualSha === expectedSha : true;
  const integrity = verifySqliteIntegrity(fullPath);

  return {
    filename: path.basename(fullPath),
    ok: checksumMatch && integrity.ok,
    checksumMatch,
    sha256: actualSha,
    integrity: integrity.detail,
    counts: integrity.counts,
  };
}

/**
 * Restores a verified backup onto a target SQLite database path.
 * For live server restoration, stop the server first (or use scripts/backup-db.mjs restore).
 */
export function restoreBackupToPath(backupPath, targetDbPath) {
  const verification = verifyBackup(backupPath);
  if (!verification.ok) {
    throw new Error('Refusing to restore: backup failed checksum or integrity verification.');
  }

  const resolvedBackup = path.isAbsolute(backupPath)
    ? backupPath
    : path.join(getBackupsDir(), path.basename(backupPath));

  // Remove stale WAL/SHM sidecar files before replacing DB file
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(`${targetDbPath}${suffix}`)) {
      fs.rmSync(`${targetDbPath}${suffix}`, { force: true });
    }
  }

  const tmpDest = `${targetDbPath}.restoring`;
  fs.copyFileSync(resolvedBackup, tmpDest);
  fs.renameSync(tmpDest, targetDbPath);

  return verifySqliteIntegrity(targetDbPath);
}

export function startScheduledBackups() {
  if (process.env.ADNEXA_DISABLE_BACKUP_TIMER === '1') return null;
  const intervalMs = parseInt(process.env.ADNEXA_BACKUP_INTERVAL_MS || String(24 * 60 * 60 * 1000), 10);
  if (!Number.isFinite(intervalMs) || intervalMs < 60_000) return null;

  const timer = setInterval(() => {
    try {
      createBackup('scheduled');
    } catch (err) {
      logEvent('error', 'scheduled_backup_failed', { error: err.message });
    }
  }, intervalMs);
  timer.unref?.();
  return timer;
}
