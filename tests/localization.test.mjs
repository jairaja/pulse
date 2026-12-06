import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const locales = ['en', 'zh-Hans', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur'];
const source = JSON.parse(read('lib/locales/en.json'));
const pending = JSON.parse(read('lib/locales/pending-release.json')).languages;
const parameters = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test('catalogs preserve translations and expose all pending release fallback messages explicitly', () => {
  for (const locale of locales) {
    const catalog = JSON.parse(read(`lib/locales/${locale}.json`));
    const missing = Object.keys(source).filter(key => !Object.hasOwn(catalog, key)).sort();
    assert.deepEqual(missing, pending[locale] ?? [], `${locale}: missing translations must be explicitly tracked and block release`);
    assert.ok(Object.keys(catalog).every(key => Object.hasOwn(source, key)), `${locale}: unknown catalog key`);
    for (const [key, value] of Object.entries(catalog)) {
      assert.ok(value.trim().length > 0, `${locale}: ${key}`);
      assert.deepEqual(parameters(value), parameters(key), `${locale}: ${key}`);
    }
  }
});

test('static product translation calls are represented in the source catalog', () => {
  for (const dir of ['app', 'components', 'lib']) {
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url)).filter(name => /\.(tsx|ts)$/.test(name))) {
      const file = ts.createSourceFile(name, read(`${dir}/${name}`), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isCallExpression(node) && (node.expression.getText(file) === 't' || node.expression.getText(file) === 'localized.t') &&
          node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
          assert.ok(Object.hasOwn(source, node.arguments[0].text), `${name}: ${node.arguments[0].text}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(file);
    }
  }
});
