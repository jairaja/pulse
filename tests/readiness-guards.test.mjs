import test from 'node:test';
import assert from 'node:assert/strict';
import { assertNoConflictMarkers, assertRequiredSections } from '../scripts/readiness-guards.mjs';

test('a conflicted runbook is rejected even when both copies contain all required headings', () => {
  const broken = [`${'<'.repeat(7)} ours`, '# Kill switch', '='.repeat(7), '# Rollback', `${'>'.repeat(7)} theirs`].join('\n');
  assert.throws(() => assertNoConflictMarkers(broken, 'runbook.md'), /Unresolved merge conflict/);
});
test('ordinary comparison/code examples are not merge markers and required controls remain mandatory', () => {
  assert.doesNotThrow(() => assertNoConflictMarkers('a < b\nA reminder about merge conflicts\n```sql\nselect 1;\n```'));
  assert.throws(() => assertRequiredSections('# Kill switch', ['Kill switch', 'Rollback'], 'runbook'), /Rollback/);
});
