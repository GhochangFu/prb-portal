// Tests of the result logic of the item-gate workflow (build plan Task 7 Step 6).
// The test runs the real file .claude/workflows/item-gate.js with fake agents, so there is no
// copy of the logic here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Finding = {
  title: string;
  file: string;
  line: number;
  severity: 'important' | 'nit';
  category: 'correctness' | 'security' | 'tests' | 'spec';
  evidence: string;
};
type Verdict = { index: number; real: boolean; severity: 'important' | 'nit'; reason: string };
type AgentOpts = { label: string; phase: string; agentType?: string };
type AgentCall = { prompt: string; opts: AgentOpts };
type GateResult = {
  passed: boolean;
  failedReviewers: string[];
  confirmed: (Finding & { verdict: string })[];
  dismissed: (Finding & { verdict: string })[];
  counts: { found: number; confirmed: number; important: number };
};
type FakeAgent = (prompt: string, opts: AgentOpts) => Promise<unknown>;

const scriptPath = fileURLToPath(
  new URL('../../../.claude/workflows/item-gate.js', import.meta.url),
);

type GateBody = (
  args: unknown,
  agent: FakeAgent,
  parallel: (thunks: (() => Promise<unknown>)[]) => Promise<unknown[]>,
  log: (msg: string) => void,
  phase: (title: string) => void,
) => Promise<GateResult>;

function loadGate(): GateBody {
  const source = readFileSync(scriptPath, 'utf8').replace('export const meta', 'const meta');
  // The constructor of async functions, from an async function of this file.
  const asyncProto = Object.getPrototypeOf(parallel) as {
    constructor: new (...params: string[]) => GateBody;
  };
  const AsyncFunction = asyncProto.constructor;
  return new AsyncFunction('args', 'agent', 'parallel', 'log', 'phase', source);
}

// Like the workflow runtime: a thunk that throws gives null.
async function parallel(thunks: (() => Promise<unknown>)[]): Promise<unknown[]> {
  return Promise.all(thunks.map((t) => t().catch(() => null)));
}

const ARGS = { itemId: 'R1-01', base: 'main', specSections: ['§5'] };

function finding(i: number, category: Finding['category']): Finding {
  return {
    title: `problem ${i}`,
    file: `src/f${i}.ts`,
    line: i,
    severity: 'important',
    category,
    evidence: 'code',
  };
}

// Runs the gate. `reviewer(category)` gives the reviewer result; `verify(indexes)` gives verdicts.
async function runGate(options: {
  reviewer: (category: string, opts: AgentOpts) => unknown;
  verify?: (indexes: number[]) => Verdict[] | null;
}): Promise<{ result: GateResult; calls: AgentCall[] }> {
  const calls: AgentCall[] = [];
  const agent: FakeAgent = (prompt, opts) => {
    calls.push({ prompt, opts });
    if (opts.phase === 'Review') {
      const category = opts.label.replace('review:', '');
      return Promise.resolve(options.reviewer(category, opts));
    }
    const indexes = [...prompt.matchAll(/^\[(\d+)\] /gm)].map((m) => Number(m[1]));
    const verdicts = options.verify ? options.verify(indexes) : null;
    return Promise.resolve(verdicts ? { verdicts } : null);
  };
  const result = await loadGate()(
    ARGS,
    agent,
    parallel,
    () => undefined,
    () => undefined,
  );
  return { result, calls };
}

const verifyCalls = (calls: AgentCall[]) => calls.filter((c) => c.opts.phase === 'Verify');

describe('item-gate result logic', () => {
  it('TC-R1-01-90 a reviewer that returns null fails the gate and is named', async () => {
    const { result } = await runGate({
      reviewer: (category) => (category === 'security' ? null : { findings: [] }),
    });
    expect(result.passed).toBe(false);
    expect(result.failedReviewers).toEqual(['security']);
  });

  it('TC-R1-01-91 no findings from all reviewers passes the gate', async () => {
    const { result } = await runGate({ reviewer: () => ({ findings: [] }) });
    expect(result.passed).toBe(true);
    expect(result.failedReviewers).toEqual([]);
    expect(result.counts.found).toBe(0);
  });

  it('TC-R1-01-92 a confirmed important finding fails the gate', async () => {
    const { result } = await runGate({
      reviewer: (category) =>
        category === 'correctness' ? { findings: [finding(1, 'correctness')] } : { findings: [] },
      verify: (indexes) =>
        indexes.map((index) => ({ index, real: true, severity: 'important', reason: 'shown' })),
    });
    expect(result.passed).toBe(false);
    expect(result.counts.important).toBe(1);
    expect(result.confirmed).toHaveLength(1);
  });

  it('TC-R1-01-93 a finding without a verdict stays confirmed as not verified', async () => {
    const { result } = await runGate({
      reviewer: (category) =>
        category === 'tests' ? { findings: [finding(1, 'tests')] } : { findings: [] },
      verify: () => null,
    });
    expect(result.confirmed).toHaveLength(1);
    expect(result.confirmed[0]?.verdict).toMatch(/^not verified/);
    expect(result.passed).toBe(false);
  });

  it('TC-R1-01-94 6 findings give one verifier call for each category', async () => {
    const byCategory: Record<string, Finding[]> = {
      correctness: [finding(1, 'correctness'), finding(2, 'correctness')],
      security: [finding(3, 'security'), finding(4, 'security')],
      tests: [finding(5, 'tests')],
      spec: [finding(6, 'spec')],
    };
    const { result, calls } = await runGate({
      reviewer: (category) => ({ findings: byCategory[category] ?? [] }),
      verify: (indexes) =>
        indexes.map((index) => ({ index, real: false, severity: 'nit', reason: 'not shown' })),
    });
    expect(result.counts.found).toBe(6);
    expect(verifyCalls(calls)).toHaveLength(4);
    expect(result.dismissed).toHaveLength(6);
    expect(result.passed).toBe(true);
  });

  it('TC-R1-01-95 5 findings give one verifier call for each finding', async () => {
    const byCategory: Record<string, Finding[]> = {
      correctness: [finding(1, 'correctness'), finding(2, 'correctness')],
      security: [finding(3, 'security'), finding(4, 'security')],
      tests: [finding(5, 'tests')],
      spec: [],
    };
    const { result, calls } = await runGate({
      reviewer: (category) => ({ findings: byCategory[category] ?? [] }),
      verify: (indexes) =>
        indexes.map((index) => ({ index, real: true, severity: 'nit', reason: 'minor' })),
    });
    expect(result.counts.found).toBe(5);
    expect(verifyCalls(calls)).toHaveLength(5);
    expect(result.passed).toBe(true);
  });

  it('TC-R1-01-96 a missing agent type falls back to the agent file', async () => {
    const { result, calls } = await runGate({
      reviewer: (category, opts) => {
        if (category === 'spec' && opts.agentType) throw new Error('unknown agent type');
        return { findings: [] };
      },
    });
    const specCalls = calls.filter((c) => c.opts.label === 'review:spec');
    expect(specCalls).toHaveLength(2);
    expect(specCalls[1]?.opts.agentType).toBeUndefined();
    expect(specCalls[1]?.prompt).toContain('.claude/agents/spec-reviewer.md');
    expect(result.failedReviewers).toEqual([]);
    expect(result.passed).toBe(true);
  });
});
