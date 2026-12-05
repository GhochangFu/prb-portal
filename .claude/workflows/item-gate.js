export const meta = {
  name: 'item-gate',
  description:
    'Review the diff of one roadmap item with 4 reviewers in parallel, then verify each finding',
  whenToUse:
    'Before the pull request of a WBPRB roadmap item (docs/process/delivery.md step 4). args = { itemId, base, specSections }',
  phases: [
    { title: 'Review', detail: 'correctness, security, tests and spec reviewers in parallel' },
    { title: 'Verify', detail: 'check each finding against the code' },
  ],
};

// Input: args = { itemId: 'R1-05', base: '<commit or branch>', specSections: ['§7', '§16'] }
// Output: { itemId, base, passed, failedReviewers: string[], confirmed: Finding[], dismissed: Finding[], counts }
// passed = every reviewer returned a result and no confirmed finding is 'important'.
// Finding = { title, file, line, severity: 'important'|'nit', category: 'correctness'|'security'|'tests'|'spec', evidence }
// Confirmed and dismissed findings also carry `verdict`, the reason of the verifier.

if (!args || typeof args.itemId !== 'string' || typeof args.base !== 'string') {
  throw new Error(
    'item-gate needs args = { itemId: string, base: string, specSections: string[] }',
  );
}
const itemId = args.itemId;
const base = args.base;
const specSections = Array.isArray(args.specSections) ? args.specSections : [];
const sections = specSections.length
  ? specSections.join(', ')
  : 'the sections in the ROADMAP.md row';

const CATEGORIES = ['correctness', 'security', 'tests', 'spec'];

const FINDING = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    file: { type: 'string' },
    line: { type: 'integer' },
    severity: { type: 'string', enum: ['important', 'nit'] },
    category: { type: 'string', enum: CATEGORIES },
    evidence: { type: 'string' },
  },
  required: ['title', 'file', 'line', 'severity', 'category', 'evidence'],
};
const FINDINGS = {
  type: 'object',
  properties: { findings: { type: 'array', items: FINDING } },
  required: ['findings'],
};
const VERDICTS = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          real: { type: 'boolean' },
          severity: { type: 'string', enum: ['important', 'nit'] },
          reason: { type: 'string' },
        },
        required: ['index', 'real', 'severity', 'reason'],
      },
    },
  },
  required: ['verdicts'],
};

const CONTEXT = [
  `Repository: the WBPRB recruitment portal (this working directory). Roadmap item: ${itemId}.`,
  `The change is \`git diff ${base}...HEAD\`. Run it, then read each changed file in full.`,
  `Design: docs/superpowers/specs/2026-12-05-prb-portal-design.md, sections ${sections}.`,
  'Rules: docs/process/delivery.md. Do not change, create or delete any file. Use git only to read.',
  'Report only problems with evidence from the code. Return an empty findings array when you find none.',
  'Line is the line in the changed file (0 for a missing part).',
].join('\n');

const REVIEWERS = [
  {
    category: 'correctness',
    agentType: null,
    prompt:
      'You are the correctness reviewer. Find bugs that the change adds: wrong logic, unhandled ' +
      'errors and edge cases, race conditions, wrong transaction or lock use, broken interfaces between ' +
      'modules, a resource that is not closed. Severity important = wrong behavior a user or operator ' +
      'can meet. Use category "correctness".',
  },
  {
    category: 'security',
    agentType: 'security-reviewer',
    prompt: 'Follow your security checklist. Use category "security".',
  },
  {
    category: 'tests',
    agentType: null,
    prompt:
      'You are the test reviewer. Check the tests of the change against docs/process/delivery.md §3: ' +
      'each plan task has tests; integration tests use real PostgreSQL and Redis (Testcontainers); no ' +
      'skipped or focused test; the assertions check behavior and not only that code ran; the audit ' +
      'test of each data change exists; the Review Focus lines of the build plan for this item have ' +
      'tests. Run the tests of the changed packages if a package.json script exists for them. Severity ' +
      'important = a required test is missing or a test cannot fail. Use category "tests".',
  },
  {
    category: 'spec',
    agentType: 'spec-reviewer',
    prompt: `Compare the change with design sections ${sections}. Use category "spec".`,
  },
];

// A project agent is in the registry only after a session restart. Without it, the default
// agent reads the agent file and follows it.
async function review(r) {
  const opts = { label: `review:${r.category}`, phase: 'Review', schema: FINDINGS };
  const prompt = `${CONTEXT}\n\n${r.prompt}`;
  if (r.agentType) {
    let res = null;
    try {
      res = await agent(prompt, { ...opts, agentType: r.agentType });
    } catch (e) {
      log(`agent type ${r.agentType} is not available (${String(e).slice(0, 80)}); using the file`);
    }
    if (res) return res;
    return agent(
      `${CONTEXT}\n\nRead .claude/agents/${r.agentType}.md. Act as that agent: follow its body. ${r.prompt}`,
      opts,
    );
  }
  return agent(prompt, opts);
}

phase('Review');
const reviews = await parallel(REVIEWERS.map((r) => () => review(r)));
// A reviewer without a result fails the gate (fail closed): its category was not reviewed.
const failedReviewers = REVIEWERS.filter((r, i) => !reviews[i]).map((r) => r.category);
failedReviewers.forEach((c) => log(`reviewer ${c} returned no result: the gate cannot pass`));

// Barrier: dedup across all reviewers before verification.
const seen = new Set();
const findings = [];
reviews.forEach((res, i) => {
  if (!res) return;
  for (const f of res.findings) {
    const finding = {
      ...f,
      category: CATEGORIES.includes(f.category) ? f.category : REVIEWERS[i].category,
    };
    const key = `${finding.file}:${finding.line}:${finding.title.toLowerCase().trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push(finding);
  }
});
log(`${findings.length} findings after dedup`);

if (findings.length === 0) {
  return {
    itemId,
    base,
    passed: failedReviewers.length === 0,
    failedReviewers,
    confirmed: [],
    dismissed: [],
    counts: { found: 0, confirmed: 0, important: 0 },
  };
}

// 5 or fewer findings: one verifier for each. More: one verifier for each category, so that a
// normal item stays under 10 agents.
const groups =
  findings.length <= 5
    ? findings.map((f, i) => [i])
    : CATEGORIES.map((c) =>
        findings.map((f, i) => (f.category === c ? i : -1)).filter((i) => i >= 0),
      ).filter((g) => g.length);

phase('Verify');
const verdictLists = await parallel(
  groups.map((group) => () => {
    const list = group.map((i) => `[${i}] ${JSON.stringify(findings[i])}`).join('\n');
    return agent(
      `${CONTEXT}\n\nYou are a skeptical verifier. For each finding below, read the code at the file and ` +
        'line, and the code around it, and decide if the problem is real in this change. A finding is ' +
        'real only when the code shows it. Default to real=false when the code does not support it, or ' +
        'when the problem is outside the change. Set severity again: important or nit. Give a short ' +
        'reason with the code that decides it. Return one verdict for each index.\n\n' +
        list,
      { label: `verify:${findings[group[0]].category}`, phase: 'Verify', schema: VERDICTS },
    ).then((res) => (res ? res.verdicts.filter((v) => group.includes(v.index)) : null));
  }),
);

const verdictByIndex = new Map();
verdictLists.forEach((vs) => (vs || []).forEach((v) => verdictByIndex.set(v.index, v)));

const confirmed = [];
const dismissed = [];
findings.forEach((f, i) => {
  const v = verdictByIndex.get(i);
  if (!v) {
    // No verdict (verifier failed): keep the finding, so that the lead agent checks it.
    confirmed.push({ ...f, verdict: 'not verified: the verifier returned no verdict' });
  } else if (v.real) {
    confirmed.push({ ...f, severity: v.severity, verdict: v.reason });
  } else {
    dismissed.push({ ...f, verdict: v.reason });
  }
});

const important = confirmed.filter((f) => f.severity === 'important').length;
return {
  itemId,
  base,
  passed: failedReviewers.length === 0 && important === 0,
  failedReviewers,
  confirmed,
  dismissed,
  counts: { found: findings.length, confirmed: confirmed.length, important },
};
