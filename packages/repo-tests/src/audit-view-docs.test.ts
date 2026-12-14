// R1-28 (Task 13): the README names the routes of the audit view, the limits, the permission
// audit.export, the error codes, the console paths and the runbook point of the index migrations.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');

describe('the README of the audit log view', () => {
  it('R1-28 docs: the README names the routes, the limits, the permission and the runbook point', () => {
    for (const text of [
      '/admin/v1/audit/events',
      '/admin/v1/audit/events/:id',
      '/admin/v1/audit/export',
      '/admin/v1/audit/chains',
      'audit.export',
      'export_too_large',
      'audit_database_unavailable',
      'audit_event_not_found',
      '/audit-log/chains',
      '/audit-log/export',
      '0013_audit_read_index',
      '0009_audit_read_index',
      '100,000',
      '31 days',
    ]) {
      expect(README, text).toContain(text);
    }
  });
});
