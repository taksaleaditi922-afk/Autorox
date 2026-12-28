// ---------------------------------------------------------------------------
// Restore a backup written by ops/backup.
//
//   node dist/ops/restore.js <backup-folder>           only into empty collections
//   node dist/ops/restore.js <backup-folder> --drop    replace existing data
//
// Without --drop it refuses to touch a database that already holds data in
// any collection of the backup, and checks that before writing anything.
// Restores through the raw driver, so documents keep their ids and tenantId.
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';

const { EJSON } = mongoose.mongo.BSON;

const restore = async () => {
  const folder = process.argv[2] ? path.resolve(process.argv[2]) : '';
  const drop = process.argv.includes('--drop');
  const manifestPath = path.join(folder, 'manifest.json');
  if (!folder || !fs.existsSync(manifestPath)) {
    throw new Error('Usage: restore <backup-folder> [--drop]  (the folder must contain manifest.json)');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const names = Object.keys(manifest.collections || {});

  await connectDB();
  const db = mongoose.connection.db;

  if (!drop) {
    for (const name of names) {
      if ((await db.collection(name).estimatedDocumentCount()) > 0) {
        throw new Error(`Collection "${name}" already has data. Re-run with --drop to replace it.`);
      }
    }
  }

  for (const name of names) {
    const collection = db.collection(name);
    if (drop) await collection.deleteMany({});

    const input = fs.createReadStream(path.join(folder, `${name}.jsonl.gz`)).pipe(zlib.createGunzip());
    const lines = readline.createInterface({ input, crlfDelay: Infinity });
    let batch: any[] = [];
    let restored = 0;
    for await (const line of lines) {
      if (!line.trim()) continue;
      batch.push(EJSON.parse(line, { relaxed: false }));
      if (batch.length === 500) {
        await collection.insertMany(batch, { ordered: false });
        restored += batch.length;
        batch = [];
      }
    }
    if (batch.length) {
      await collection.insertMany(batch, { ordered: false });
      restored += batch.length;
    }

    for (const index of manifest.collections[name].indexes || []) {
      const { key, v, ns, ...options } = index;
      await collection.createIndex(key, options).catch((err: any) => {
        console.warn(`${name}: could not recreate index ${index.name}: ${err.message}`);
      });
    }
    console.log(`${name}: ${restored} of ${manifest.collections[name].count} document(s) restored`);
  }

  console.log(`Restore of ${path.basename(folder)} into "${db.databaseName}" complete.`);
  await disconnectDB();
};

restore().catch(async (error) => {
  console.error('Restore failed:', error?.message || error);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
