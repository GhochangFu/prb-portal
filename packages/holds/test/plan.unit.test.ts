// R1-68: the pure rule holdPlanOf (assumptions A1 to A5 of the test-case file). In a group of
// linked accounts in 1 drive, the complete application with the earliest submittedAt stays valid
// (a tie: the lower id). The others are held; a held first is lifted; an open hold that names an
// old first moves to the new first. A released application is not held again.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { holdPlanOf, type HoldMember } from '../src/plan.js';

const ta = new Date('2024-03-10T06:30:00.000Z');
const plus = (date: Date, ms: number): Date => new Date(date.getTime() + ms);
const tb = plus(ta, 60_000);
const tc = plus(ta, 120_000);

function m(id: string, at: Date, change: Partial<HoldMember> = {}): HoldMember {
  return {
    id,
    state: 'submitted',
    paymentState: 'not_required',
    submittedAt: at,
    released: false,
    openHoldValidId: null,
    ...change,
  };
}

const NONE = { validId: null, hold: [], lift: [], move: [] };

describe('holdPlanOf', () => {
  it('TC-R1-68-01 the earliest submittedAt stays valid, not the lowest id', () => {
    expect(holdPlanOf([m('7', ta), m('3', tb), m('9', tc)])).toStrictEqual({
      validId: '7',
      hold: [
        { id: '3', validId: '7' },
        { id: '9', validId: '7' },
      ],
      lift: [],
      move: [],
    });
  });

  it('TC-R1-68-02 a tie gives the lower id, and 1 ms earlier wins over the lower id', () => {
    // (a) The ids compare as numbers: '5' < '12'.
    expect(holdPlanOf([m('12', ta), m('5', ta)])).toStrictEqual({
      validId: '5',
      hold: [{ id: '12', validId: '5' }],
      lift: [],
      move: [],
    });
    // (b)
    expect(holdPlanOf([m('5', plus(ta, 1)), m('12', ta)])).toStrictEqual({
      validId: '12',
      hold: [{ id: '5', validId: '12' }],
      lift: [],
      move: [],
    });
  });

  it('TC-R1-68-03 only a complete application is a member (exact compare)', () => {
    const at = (n: number): Date => plus(ta, n * 10_000);
    const others = [
      m('1', at(0), { paymentState: 'pending' }),
      m('2', at(1), { paymentState: null }),
      m('3', at(2), { state: 'cancelled' }),
      m('4', at(3), { state: null, paymentState: null }),
      m('5', at(4), { state: 'SUBMITTED' }),
      m('6', at(5), { paymentState: 'NOT_REQUIRED' }),
    ];
    const members = [...others, m('7', at(6), { paymentState: 'paid' }), m('8', at(7))];
    expect(holdPlanOf(members)).toStrictEqual({
      validId: '7',
      hold: [{ id: '8', validId: '7' }],
      lift: [],
      move: [],
    });
    expect(holdPlanOf(others)).toStrictEqual(NONE);
  });

  it('TC-R1-68-04 a held application is a member and gets no change', () => {
    expect(
      holdPlanOf([m('1', ta), m('2', tb, { state: 'held', openHoldValidId: '1' }), m('3', tc)]),
    ).toStrictEqual({ validId: '1', hold: [{ id: '3', validId: '1' }], lift: [], move: [] });
  });

  it('TC-R1-68-05 a released application is not held again and can be the first', () => {
    // (a)
    expect(holdPlanOf([m('1', ta), m('2', tb, { released: true }), m('3', tc)]).hold).toStrictEqual(
      [{ id: '3', validId: '1' }],
    );
    // (b)
    expect(holdPlanOf([m('2', ta, { released: true }), m('1', tb)])).toStrictEqual({
      validId: '2',
      hold: [{ id: '1', validId: '2' }],
      lift: [],
      move: [],
    });
  });

  it('TC-R1-68-06 a held first is lifted, and the other holds move to it', () => {
    // (a)
    expect(holdPlanOf([m('2', tb, { state: 'held', openHoldValidId: '1' })])).toStrictEqual({
      validId: '2',
      hold: [],
      lift: ['2'],
      move: [],
    });
    // (b)
    expect(
      holdPlanOf([
        m('2', tb, { state: 'held', openHoldValidId: '1' }),
        m('3', tc, { state: 'held', openHoldValidId: '1' }),
      ]),
    ).toStrictEqual({ validId: '2', hold: [], lift: ['2'], move: [{ id: '3', validId: '2' }] });
  });

  it('TC-R1-68-07 a repeated plan has no change', () => {
    // (a)
    const group = [
      m('7', ta),
      m('3', tb, { state: 'held', openHoldValidId: '7' }),
      m('9', tc, { state: 'held', openHoldValidId: '7' }),
    ];
    const done = { validId: '7', hold: [], lift: [], move: [] };
    expect(holdPlanOf(group)).toStrictEqual(done);
    expect(holdPlanOf(group)).toStrictEqual(done);
    // (b)
    expect(holdPlanOf([m('4', ta)])).toStrictEqual({ validId: '4', hold: [], lift: [], move: [] });
    // (c)
    expect(holdPlanOf([])).toStrictEqual(NONE);
  });

  it('TC-R1-68-08 the order of the input has no effect, and the module has no database and no clock', () => {
    const a = m('7', ta);
    const b = m('3', tb);
    const c = m('9', tc);
    const expected = holdPlanOf([a, b, c]);
    const orders = [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ];
    for (const order of orders) expect(holdPlanOf(order)).toStrictEqual(expected);
    expect(expected.validId).toBe('7');

    const source = readFileSync(fileURLToPath(new URL('../src/plan.ts', import.meta.url)), 'utf8');
    // The code lines only (a comment can name the words).
    const code = source
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    for (const word of ['kysely', "'pg'", 'connections', 'Date.now', 'new Date()']) {
      expect(code, word).not.toContain(word);
    }
  });

  it('TC-R1-68-09 a link of 2 groups holds the old first and moves its hold', () => {
    expect(
      holdPlanOf([m('1', ta), m('2', tb), m('3', tc, { state: 'held', openHoldValidId: '2' })]),
    ).toStrictEqual({
      validId: '1',
      hold: [{ id: '2', validId: '1' }],
      lift: [],
      move: [{ id: '3', validId: '1' }],
    });
  });
});
