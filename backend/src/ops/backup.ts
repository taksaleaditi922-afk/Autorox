// ---------------------------------------------------------------------------
// Database backup for hosts without mongodump (MongoDB Atlas free tier has no
// automatic backups).
//
//   node dist/ops/backup.js            (production, via bin/run on the server)
//   npx tsx src/ops/backup.ts          (development)
//
// Writes every collection as gzipped Extended JSON lines plus its index
// definitions to BACKUP_DIR/<timestamp>/, then deletes backups older than
// BACKUP_KEEP_DAYS. Restore with ops/restore.
//
// Backups contain everything, including password hashes: the folders are
// created readable by the owner only. Keep copies off the server too.
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';

const { EJSON } = mongoose.mongo.BSON;

const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || 'backups');
const KEEP_DAYS = parseInt(process.env.BACKUP_KEEP_DAYS || '', 10) || 14;
const STAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}/;

async function dumpCollection(db: any, name: string, target: string): Promise<number> {
  let count = 0;
  const cursor = db.collection(name).find({}, { batchSize: 500 });
  const lines = Readable.from((async function* () {
    for await (const doc of cursor) {
      count += 1;
      yield `${EJSON.stringify(doc, { relaxed: false })}\n`;
    }
  })());
  await pipeline(lines, zlib.createGzip(), fs.createWriteStream(path.join(target, `${name}.jsonl.gz`), { mode: 0o600 }));
  return count;
}

function pruneOldBackups(now = Date.now()) {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const cutoff = now - KEEP_DAYS * 86400000;
  const removed: string[] = [];
  for (const entry of fs.readdirSync(BACKUP_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || !STAMP_PATTERN.test(entry.name)) continue;
    const full = path.join(BACKUP_DIR, entry.name);
    if (fs.statSync(full).mtimeMs < cutoff) {
      fs.rmSync(full, { recursive: true, force: true });
      removed.push(entry.name);
    }
  }
  return removed;
}

const backup = async () => {
  await connectDB();
  const db = mongoose.connection.db;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(BACKUP_DIR, stamp);
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  fs.chmodSync(BACKUP_DIR, 0o700);

  const collections = (await db.listCollections({ type: 'collection' }).toArray())
    .map((c: any) => c.name)
    .filter((name: string) => !name.startsWith('system.'))
    .sort();

  const manifest: Record<string, any> = { database: db.databaseName, createdAt: new Date().toISOString(), collections: {} };
  for (const name of collections) {
    const count = await dumpCollection(db, name, target);
    const indexes = (await db.collection(name).indexes()).filter((index: any) => index.name !== '_id_');
    manifest.collections[name] = { count, indexes };
    console.log(`${name}: ${count} document(s)`);
  }
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });

  const removed = pruneOldBackups();
  console.log(`Backup written to ${target}${removed.length ? `; removed ${removed.length} backup(s) older than ${KEEP_DAYS} days` : ''}.`);
  await disconnectDB();
};

backup().catch(async (error) => {
  console.error('Backup failed:', error?.message || error);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
