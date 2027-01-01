// 1 complete re-check run with no HTTP (R1-92): the plan, the start, the entries and the finish.
// For the tests that need a stored re-check list.
import { finishRecheck, startRecheck, writeRecheckItems } from '../publish/recheck-store.js';
import { collectRecheck, readMarker } from '../publish/recheck-run.js';
import { planPublish, readVersionConfig } from '../publish/store.js';
import type {
  ApplicationSource,
  Db,
  Outcome,
  RecheckExpectation,
  Refusal,
  Trx,
} from '../publish/types.js';

/** A heartbeat that is older than this is dead. */
const DEAD_MS = 60_000;

/** 1 write of the test in withAudit, read committed. It gives the result of `fn`. */
export type RunStep = <T extends { ok: boolean }>(fn: (trx: Trx) => Promise<T>) => Promise<T>;

/** The publish of a corrigendum from its plan to the open list, or the first refusal. */
export async function runRecheck(
  db: Db,
  step: RunStep,
  source: ApplicationSource,
  input: { driveCode: string; version: number; actorId: string; now: Date },
): Promise<
  Outcome<{
    state: 'awaiting_recheck';
    recheck: { checked: number; notEligible: number; feeChanged: number };
  }>
> {
  const { driveCode, version, actorId, now } = input;
  const plan = await planPublish(db, { driveCode, version });
  if (!plan.ok) return plan;
  if (plan.kind === 'first') throw new Error('run_recheck_first_publish');
  const expect: RecheckExpectation =
    plan.kind === 'renew' ? { kind: 'renew', stored: plan.stored } : { kind: 'corrigendum' };
  const marker = await readMarker(source, driveCode, version);
  const started: Outcome<{ runId: string }> = await step((trx) =>
    startRecheck(trx, { driveCode, version, expect, marker, now, deadMs: DEAD_MS }),
  );
  if (!started.ok) return started satisfies { ok: false } & Refusal;
  const { runId } = started;
  const run = await collectRecheck(source, {
    driveCode,
    oldConfig: plan.oldConfig,
    newConfig: plan.newConfig,
    configOf: async (older) => {
      const found = await readVersionConfig(db, driveCode, older);
      return found.ok ? found.config : null;
    },
    emit: async (entries) => {
      await step(async (trx) => ({ ok: await writeRecheckItems(trx, runId, entries) }));
    },
  });
  return step((trx) =>
    finishRecheck(trx, { runId, driveCode, version, actorId, now, expect, run }),
  );
}
