import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Supabase's pg_prove container mounts the selected SQL files, not their sibling helpers.
// Expand relative includes before invoking it, retaining each suite's transaction and TAP plan.
export async function expandSql(file, root, ancestors = []) {
  const absolute = path.resolve(file), relative = path.relative(path.resolve(root), absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('SQL include escapes the test directory.');
  if (ancestors.includes(absolute)) throw new Error('Cyclic SQL test include.');
  const source = await readFile(absolute, 'utf8');
  const lines = [];
  for (const line of source.split('\n')) {
    const include = /^\s*\\ir\s+([^\s]+)\s*$/.exec(line);
    if (include) {
      lines.push(await expandSql(path.resolve(path.dirname(absolute), include[1]), root, [...ancestors, absolute]));
    } else {
      if (/^\s*\\(?:i|ir)\b/.test(line)) throw new Error('Unsupported SQL include syntax. Use a plain relative path.');
      lines.push(line);
    }
  }
  return lines.join('\n');
}

export async function prepareDatabaseTests(root = path.resolve('supabase/tests')) {
  const output = path.join(root, '.generated');
  const files = (await readdir(path.join(root, 'database'))).filter(name => name.endsWith('.sql')).sort();
  if (!files.length) throw new Error('No database test suites found.');
  // Read everything before replacing old output, so a missing helper cannot produce a partial run.
  const suites = await Promise.all(files.map(async name => [name, await expandSql(path.join(root, 'database', name), root)]));
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const [name, sql] of suites) await writeFile(path.join(output, name), sql);
  return suites.length;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Prepared ${await prepareDatabaseTests()} self-contained SQL suites for Supabase pg_prove.`);
}
