import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { expandSql, prepareDatabaseTests } from '../scripts/prepare-database-tests.mjs';

test('all real SQL suites expand without depending on container-visible sibling files', async () => {
  const root = path.resolve('supabase/tests');
  const helper = await readFile(path.join(root, 'helpers/session-fixtures.sql'), 'utf8');
  for (const name of await readdir(path.join(root, 'database'))) {
    if (!name.endsWith('.sql')) continue;
    const file = path.join(root, 'database', name), original = await readFile(file, 'utf8');
    const bundled = await expandSql(file, root);
    assert.doesNotMatch(bundled, /^\s*\\(?:i|ir)\b/m);
    assert.equal(bundled, original.replace(/^\s*\\ir ..\/helpers\/session-fixtures.sql\s*$/m, () => helper));
  }
});

test('packaging removes stale suites and rejects missing, escaping and cyclic includes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pulse-sql-'));
  try {
    await mkdir(path.join(root, 'database')); await mkdir(path.join(root, '.generated'));
    await writeFile(path.join(root, '.generated/stale.sql'), 'select 1;');
    const file = path.join(root, 'database/test.sql');
    await writeFile(file, 'begin;\nselect plan(1);\nrollback;\n');
    assert.equal(await prepareDatabaseTests(root), 1);
    assert.deepEqual(await readdir(path.join(root, '.generated')), ['test.sql']);
    await writeFile(file, '\\ir missing.sql'); await assert.rejects(prepareDatabaseTests(root), /ENOENT/);
    await writeFile(file, '\\ir ../../outside.sql'); await assert.rejects(prepareDatabaseTests(root), /escapes/);
    await writeFile(file, '\\ir test.sql'); await assert.rejects(prepareDatabaseTests(root), /Cyclic/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
