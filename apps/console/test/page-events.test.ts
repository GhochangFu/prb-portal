import { EventEmitter } from 'node:events';
import type { Page } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { recordPageEvents } from '../e2e/admin/page-events';

const ORIGIN = 'http://127.0.0.1:3102';

function request(method: string, path: string, headers: Record<string, string> = {}) {
  return { method: () => method, url: () => `${ORIGIN}${path}`, headers: () => headers };
}

describe('recordPageEvents', () => {
  it('TC-R1-01-101 records the calls to M and the page loads, and no query, header or body', () => {
    const main = { url: () => `${ORIGIN}/sign-in?returnTo=%2Fdashboard` };
    const emitter = Object.assign(new EventEmitter(), { mainFrame: () => main });
    const events = recordPageEvents(emitter as unknown as Page);

    const extend = request('POST', '/admin/v1/session/extend?q=secret-1', { cookie: 'secret-2' });
    const read = request('GET', '/admin/v1/session', { 'x-prb-background': '1' });
    emitter.emit('request', extend);
    emitter.emit('response', { request: () => extend, status: () => 200 });
    emitter.emit('request', read);
    emitter.emit('requestfailed', read);
    emitter.emit('request', request('GET', '/_next/static/app.js'));
    emitter.emit('framenavigated', main);
    emitter.emit('framenavigated', { url: () => `${ORIGIN}/frame` });

    expect(events.map((line) => line.replace(/^\+\d+ ms /, ''))).toEqual([
      'request POST /admin/v1/session/extend',
      'response POST /admin/v1/session/extend 200',
      'request GET /admin/v1/session (background)',
      'failed GET /admin/v1/session (background)',
      'page /sign-in',
    ]);
    for (const line of events) expect(line).toMatch(/^\+\d+ ms /);
  });
});
