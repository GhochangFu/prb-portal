import { describe, expect, it } from 'vitest';
import { controlsTransaction } from '../src/migration-scan.js';

describe('migration scan', () => {
  it.each([
    'commit;',
    'select 1; END;',
    'start transaction;',
    'savepoint a;',
    'release savepoint a;',
    'abort;',
    '/* x */ rollback',
    'create index concurrently i on t (c);',
  ])('TC-R1-02-75 refuses %j', (text) => {
    expect(controlsTransaction(text)).toBe(true);
  });

  it.each([
    "select 'a;commit;b';",
    "select E'it\\'s; commit;';",
    'select "begin" from t;',
    '/* outer /* inner */ commit; */ select 1;',
    'do $body$ begin perform 1; commit; end $body$;',
    'select $1, a$b$c;',
    '-- rollback;\nselect 1;',
    'create table t_commit (id int);',
    "select 'open",
  ])('TC-R1-02-75 accepts %j', (text) => {
    expect(controlsTransaction(text)).toBe(false);
  });
});
