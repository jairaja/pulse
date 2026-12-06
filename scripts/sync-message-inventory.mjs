import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

// Inventory actual UI strings; never pretend English copies are translations.
const original = JSON.parse(readFileSync('lib/locales/en.json', 'utf8'));
const source = { ...original };
function literals(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) source[node.text] ??= node.text;
  else if (ts.isConditionalExpression(node)) { literals(node.whenTrue); literals(node.whenFalse); }
}
function inventory(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { inventory(`${dir}/${entry.name}`); continue; }
    if (!/\.(tsx|ts)$/.test(entry.name)) continue;
    const file = ts.createSourceFile(entry.name, readFileSync(`${dir}/${entry.name}`, 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node) {
      if (ts.isCallExpression(node) && ['t', 'localized.t'].includes(node.expression.getText(file)) && node.arguments[0]) literals(node.arguments[0]);
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
}
for (const dir of ['app', 'components', 'lib']) inventory(dir);
const pending = { version: '2026-12-06', note: 'Explicit English fallback for new release copy awaiting translation and native review. Production readiness fails while entries remain.', languages: {} };
for (const code of ['zh-Hans', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur']) {
  const catalog = JSON.parse(readFileSync(`lib/locales/${code}.json`, 'utf8'));
  pending.languages[code] = Object.keys(source).filter(key => !Object.hasOwn(catalog, key)).sort();
}
if (process.argv.includes('--write')) {
  writeFileSync('lib/locales/en.json', JSON.stringify(source, null, 2) + '\n');
  writeFileSync('lib/locales/pending-release.json', JSON.stringify(pending, null, 2) + '\n');
} else if (Object.keys(source).length !== Object.keys(original).length
  || JSON.stringify(JSON.parse(readFileSync('lib/locales/pending-release.json', 'utf8'))) !== JSON.stringify(pending)) {
  throw new Error('Message inventory changed. Run npm run verify:localization -- --write, then review translations.');
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(pending.languages).map(([code, keys]) => [code, keys.length]))));
