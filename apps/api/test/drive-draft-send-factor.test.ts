// The second factor of the send of a draft (R1-108, owner answer Q7): less than 300 s old and of
// the same session. A refusal comes before the check and writes nothing.
import type * as Draft from '@prb/drive-config/draft';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelSend,
  d1,
  getDraft,
  nothingWritten,
  requestRows,
  sendOf,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import type { PublishWorld } from './publish-world.js';
import { code, expectError } from './staff-world.js';

// The check of the send runs in sendDraft of the store.
const store = vi.hoisted(() => ({ sends: 0 }));
vi.mock('@prb/drive-config/draft', async (importOriginal) => {
  const actual = await importOriginal<typeof Draft>();
  return {
    ...actual,
    sendDraft: (...args: Parameters<typeof actual.sendDraft>) => {
      store.sends += 1;
      return actual.sendDraft(...args);
    },
  };
});

const world = useDraftWorld();
const RENEW = '/admin/v1/session/second-factor/renew';

beforeEach(() => {
  store.sends = 0;
});

describe('the second factor of the send', () => {
  it('TC-R1-108-104 the second factor is of this session and of the last 300 s', async () => {
    const w = world();
    const { id } = await d1(w);
    const first = await w.cookie('SA1');
    const admin = await w.cookie('PA1');
    const send = (cookie: string, reason: string | null = 'Order 12/2026') =>
      w.M.send('post', sendOf(id), { cookie, body: { revision: 1, reason } });
    const cancel = async (w2: PublishWorld) => {
      const { request } = await getDraft(w2, id);
      expect((await cancelSend(w2, id, request?.id ?? '')).status).toBe(200);
    };

    // PA1 with a new second factor, and later with an old one.
    let before = await stateOf(w);
    expectError(await send(admin), 403, 'forbidden');
    await nothingWritten(w, before);

    w.at(60);
    const second = await w.login(w.M, w.account('SA1'));
    w.at(300);
    before = await stateOf(w);
    // Only the other session has a new second factor.
    expectError(await send(first), 403, 'second_factor_required');
    // The factor comes before the reason.
    expectError(await send(first, null), 403, 'second_factor_required');
    expectError(await send(admin), 403, 'forbidden');
    const isRecent = vi
      .spyOn(w.M.runtime().recentFactor, 'isRecent')
      .mockRejectedValue(new Error('redis'));
    try {
      expectError(await send(second), 500, 'internal_error');
      expectError(await send(admin), 403, 'forbidden');
      expect(isRecent).toHaveBeenCalledTimes(1);
    } finally {
      isRecent.mockRestore();
    }
    await nothingWritten(w, before);
    expect(await requestRows(w)).toStrictEqual([]);
    expect(await w.auditEvents('drive_config_draft.sent')).toStrictEqual([]);
    expect(store.sends).toBe(0);

    w.at(359);
    const last = await send(second);
    expect(last.status, last.text).toBe(200);
    expect(store.sends).toBe(1);
    await cancel(w);

    const secret = w.account('SA1').totpSecret ?? '';
    const renewed = await w.M.send('post', RENEW, {
      cookie: first,
      body: { code: code(secret, w.step()) },
    });
    expect(renewed.status, renewed.text).toBe(204);
    w.at(360);
    expectError(await send(second), 403, 'second_factor_required');
    const again = await send(first);
    expect(again.status, again.text).toBe(200);
    expect(await requestRows(w)).toHaveLength(2);
    expect(store.sends).toBe(2);
  });
});
