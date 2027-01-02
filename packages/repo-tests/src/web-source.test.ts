// R1-35: the source of the 2 web apps. No raw HTML and no outside script (TC-R1-35-21), an access
// decision for each route handler (TC-R1-35-22), and no setting in the client code (TC-R1-35-25).
import { existsSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';
import {
  allProductSources,
  calledName,
  filesWith,
  literalText,
  literalTexts,
  nodesOf,
  parseText,
  runtimeImports,
  treeOf,
} from './security-sources.js';
import { text } from './sources.js';

const WEB = ['apps/portal', 'apps/console', 'packages/ui'];
const APPS = ['portal', 'console'] as const;

// --- TC-R1-35-21 ------------------------------------------------------------------------------

const RAW_HTML_NAMES = new Set([
  'dangerouslySetInnerHTML',
  'innerHTML',
  'outerHTML',
  'insertAdjacentHTML',
  'createContextualFragment',
  'setHTMLUnsafe',
  'parseHTMLUnsafe',
  'srcDoc',
  'srcdoc',
]);
const OUTSIDE_ELEMENTS = new Set(['script', 'iframe', 'object', 'embed', 'base']);
const HTML_TAG = /<\/?[a-z!][^>]*>?/i;

// true for a text with an HTML tag. '<time>' is the place of the time in a message of the session
// warning (apps/console/lib/session-warning.ts): the page shows the message as text.
function hasTag(value: string | undefined): boolean {
  return HTML_TAG.test((value ?? '').replaceAll('<time>', ''));
}

// Each hit of unsafeWeb has one of these words.
const UNSAFE_WORDS = new RegExp(
  [
    ...RAW_HTML_NAMES,
    ...[...OUTSIDE_ELEMENTS].map((name) => `<\\s*${name}`),
    ...['javascript:', 'next/script', 'importScripts', 'createElement', 'document\\s*\\.\\s*write'],
    ...['\\bFunction\\b', '\\beval\\b', 'setTimeout', 'setInterval'],
  ].join('|'),
  'i',
);

// The raw HTML, the code from a text and the scripts of a file.
function unsafeWeb(tree: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const node of nodesOf(tree)) {
    const value = literalText(node);
    if (ts.isIdentifier(node) && RAW_HTML_NAMES.has(node.text)) out.push(node.text);
    if (value !== undefined && RAW_HTML_NAMES.has(value)) out.push(value);
    if (value !== undefined && /^\s*javascript:/i.test(value)) out.push('javascript:');
    if (value !== undefined && /<script/i.test(value)) out.push('<script');
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      if (OUTSIDE_ELEMENTS.has(tag)) out.push(`<${tag}>`);
    }
    if (ts.isNewExpression(node) && node.expression.getText(tree) === 'Function') {
      out.push('new Function');
    }
    if (ts.isCallExpression(node)) {
      const name = calledName(node);
      const first = node.arguments[0];
      const given = first === undefined ? undefined : literalText(first);
      if (name === 'eval' || name === 'Function' || name === 'importScripts') out.push(`${name}()`);
      if (/^document\.write(ln)?$/.test(node.expression.getText(tree))) out.push('document.write');
      if (name === 'createElement' && given !== undefined && OUTSIDE_ELEMENTS.has(given)) {
        out.push(`createElement('${given}')`);
      }
      if ((name === 'setTimeout' || name === 'setInterval') && given !== undefined) {
        out.push(`${name}(text)`);
      }
    }
  }
  if (runtimeImports(tree).includes('next/script')) out.push('next/script');
  return out;
}

// The only file that makes an HTML document of a text: plainPage and valuesPage of the console.
const HTML_MAKER = 'apps/console/lib/status-page.ts';
// The parts of its HTML that are not 1 call of escapeHtml. Each one is a fixed text, or a cell whose
// text goes through escapeHtml in the function `cell`.
const HTML_PARTS = [
  `langOf(text) === 'bn' ? ' lang="bn"' : ''`,
  'headers.map((name) => `<th scope="col">${name}</th>`).join(\'\')',
  'name', // of headers: 3 fixed texts
  "withPresent ? cell(present ?? '') : ''",
  'cell(typed)',
];
// The files that answer with an HTML text. Each one takes the text from plainPage or
// unavailablePage (with the title and the text of the messages, and the request ID).
const HTML_ANSWERS = [
  'apps/console/app/audit-log/export/route.ts',
  'apps/console/app/drives/[code]/official-pdf/[uploadId]/act/route.ts',
  'apps/console/app/drives/[code]/official-pdf/[uploadId]/file/route.ts',
  'apps/console/app/drives/[code]/versions/[version]/act/route.ts',
  'apps/console/app/drives/[code]/versions/[version]/files/[name]/route.ts',
  'apps/console/app/drives/[code]/versions/[version]/recheck/export/route.ts',
  'apps/console/app/duplicates/[id]/act/route.ts',
  'apps/console/app/helpdesk/candidates/[candidateId]/files/[driveCode]/[slot]/route.ts',
  'apps/console/app/holds/[drive]/[id]/act/route.ts',
  'apps/console/app/master-data/export/route.ts',
  'apps/console/app/staff/[id]/[action]/act/route.ts',
  'apps/console/lib/draft-act.server.ts',
  'apps/console/lib/master-act.server.ts',
  'apps/console/proxy.ts',
];

describe('raw HTML and scripts of the web source', () => {
  // packages/ui/scripts runs at build time only.
  const files = allProductSources(...WEB).filter(
    (file) => !file.startsWith('packages/ui/scripts/'),
  );

  it('TC-R1-35-21 the portal, the console and @prb/ui have no raw HTML, no eval and no script link', () => {
    for (const dir of WEB) {
      expect(files.filter((file) => file.startsWith(`${dir}/`)).length, dir).toBeGreaterThan(50);
    }
    expect(
      filesWith(files, UNSAFE_WORDS).flatMap((file) =>
        unsafeWeb(treeOf(file)).map((use) => `${file}: ${use}`),
      ),
      'Render text with React. It escapes the text, and the CSP allows no outside script.',
    ).toEqual([]);
    // It parses each source file: a slow machine of the CI needs more than 30 s.
  }, 120_000);

  it('TC-R1-35-21 only plainPage makes an HTML text, and it escapes each value', () => {
    // apps/portal/guide is a command that drives a browser (R1-144). No page uses it (TC-R1-144-24).
    const served = files.filter((file) => !file.startsWith('apps/portal/guide/'));
    const makers = served.filter((file) => literalTexts(treeOf(file)).some(hasTag));
    expect(makers, 'Use plainPage of apps/console/lib/status-page.ts.').toEqual([HTML_MAKER]);
    const spans = nodesOf(treeOf(HTML_MAKER))
      .filter((node) => ts.isTemplateExpression(node))
      .filter((node) => hasTag(literalText(node)))
      .flatMap((node) => node.templateSpans.map((span) => span.expression.getText()));
    expect(spans.length).toBeGreaterThanOrEqual(4);
    expect(
      [...new Set(spans.filter((span) => !/^escapeHtml\(\w+(\.\w+)?\)$/.test(span)))].sort(),
      'Put the value through escapeHtml.',
    ).toEqual([...HTML_PARTS].sort());
    expect(text(HTML_MAKER)).toContain(
      "const headers = ['Field', ...(withPresent ? ['Value now'] : []), 'Your value'];",
    );
    for (const entity of ['&amp;', '&lt;', '&gt;', '&quot;', '&#39;']) {
      expect(text(HTML_MAKER)).toContain(`'${entity}'`);
    }

    const answers = served.filter((file) =>
      literalTexts(treeOf(file)).some((value) => value.startsWith('text/html')),
    );
    expect(
      answers,
      'An HTML answer takes its text from plainPage. Then add the file to HTML_ANSWERS.',
    ).toEqual([...HTML_ANSWERS].sort());
    for (const file of answers) {
      const names = nodesOf(treeOf(file))
        .filter((node) => ts.isCallExpression(node))
        .map(calledName);
      expect(
        names.some((name) => name === 'plainPage' || name === 'unavailablePage'),
        file,
      ).toBe(true);
    }
  });

  it('TC-R1-35-21 (checks) the scan finds each kind of problem', () => {
    const found = (source: string): string[] => {
      const uses = unsafeWeb(parseText('sample.tsx', source));
      // The word filter lets each problem through.
      if (uses.length > 0) expect(source).toMatch(UNSAFE_WORDS);
      return uses;
    };
    expect(found('<p dangerouslySetInnerHTML={{ __html: text }} />')).toEqual([
      'dangerouslySetInnerHTML',
    ]);
    expect(found('node.innerHTML = text;')).toEqual(['innerHTML']);
    expect(found("node['outerHTML'] = text;")).toEqual(['outerHTML']);
    expect(found('eval(text);')).toEqual(['eval()']);
    expect(found('new Function(text);')).toEqual(['new Function']);
    expect(found('document.write(text);')).toEqual(['document.write']);
    expect(found("setTimeout('run()', 1);")).toEqual(['setTimeout(text)']);
    expect(found('setTimeout(run, 1);')).toEqual([]);
    expect(found('<script src="https://example.test/a.js" />')).toEqual(['<script>']);
    expect(found("import Script from 'next/script';")).toEqual(['next/script']);
    expect(found("document.createElement('script');")).toEqual(["createElement('script')"]);
    expect(found('<a href="javascript:run()">x</a>')).toEqual(['javascript:']);
    expect(found('// innerHTML\n<p>{text}</p>')).toEqual([]);
  });
});

// --- TC-R1-35-22 ------------------------------------------------------------------------------

// public: needs no session; the handler gives no data of a person and calls no API that needs one.
// session: the handler checks the staff session cookie before any call to the admin group. The
// admin group then checks the permission of the call.
type Access = 'public' | 'session';
interface RouteDecision {
  methods: Partial<Record<HttpMethod, Access>>;
  reason: string;
}
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

const ROUTES: Record<string, RouteDecision> = {
  'apps/portal/app/api/health/route.ts': {
    methods: { GET: 'public' },
    reason: 'the health check of the platform, a fixed answer',
  },
  'apps/portal/app/display/route.ts': {
    methods: { POST: 'public' },
    reason: 'sets the display cookies of the caller from closed lists',
  },
  'apps/console/app/api/health/route.ts': {
    methods: { GET: 'public' },
    reason: 'the health check of the platform, a fixed answer',
  },
  'apps/console/app/display/route.ts': {
    methods: { POST: 'public' },
    reason: 'sets the display cookies of the caller from closed lists',
  },
  'apps/console/app/menu-size/route.ts': {
    methods: { POST: 'public' },
    reason: 'sets the menu size cookie of the caller from a closed list',
  },
  'apps/console/app/audit-log/export/route.ts': {
    methods: { GET: 'session' },
    reason: 'the CSV file of the audit log',
  },
  'apps/console/app/contact-changes/candidates/[candidateId]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'an action on the contacts of a candidate',
  },
  'apps/console/app/contact-changes/candidates/[candidateId]/lock/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the lock and the unlock of a candidate account',
  },
  'apps/console/app/contact-changes/candidates/[candidateId]/lock/renew/route.ts': {
    methods: { POST: 'session' },
    reason: 'the code step before the lock or the unlock of a candidate account',
  },
  'apps/console/app/contact-changes/candidates/[candidateId]/renew/route.ts': {
    methods: { POST: 'session' },
    reason: 'the code step before an action on the contacts',
  },
  'apps/console/app/contact-changes/find/route.ts': {
    methods: { POST: 'session' },
    reason: 'finds a candidate',
  },
  'apps/console/app/contact-changes/requests/[id]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the decision of a contact request',
  },
  'apps/console/app/contact-changes/requests/[id]/renew/route.ts': {
    methods: { POST: 'session' },
    reason: 'the code step before the decision of a contact request',
  },
  'apps/console/app/drives/config-drafts/[id]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'an action on a draft of a drive configuration',
  },
  'apps/console/app/drives/config-drafts/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the start of a draft of a drive configuration',
  },
  // R1-131: the PDF is public by design, so the portal route needs no session. It calls 1 public
  // route of the candidate group, with no value of a person, and keeps each link for 20 s.
  'apps/portal/app/drives/[code]/official-pdf/route.ts': {
    methods: { GET: 'public', HEAD: 'public' },
    reason: 'the signed link of the public PDF of an advertisement; HEAD gives 405 only',
  },
  'apps/portal/app/bn/drives/[code]/official-pdf/route.ts': {
    methods: { GET: 'public', HEAD: 'public' },
    reason: 'the same route for the Bengali page',
  },
  'apps/portal/app/drives/[code]/how-to-apply/[file]/route.ts': {
    methods: { GET: 'public' },
    reason: 'a picture of the public guide of a drive; only the names of its checked JSON file',
  },
  'apps/console/app/drives/[code]/official-pdf/[uploadId]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the approval or the removal of an official PDF',
  },
  'apps/console/app/drives/[code]/official-pdf/[uploadId]/file/route.ts': {
    methods: { GET: 'session', HEAD: 'public' },
    reason: 'the file of an official PDF for the approver; HEAD gives 405 only',
  },
  'apps/console/app/drives/[code]/versions/[version]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'an action on a version of a drive',
  },
  'apps/console/app/drives/[code]/versions/[version]/files/[name]/route.ts': {
    methods: { GET: 'session' },
    reason: 'a file of a recorded version for git',
  },
  'apps/console/app/drives/[code]/versions/[version]/recheck/export/route.ts': {
    methods: { GET: 'session' },
    reason: 'the CSV file of a re-check',
  },
  'apps/console/app/duplicates/[id]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the decision of a duplicate pair',
  },
  'apps/console/app/helpdesk/candidates/[candidateId]/files/[driveCode]/[slot]/route.ts': {
    methods: { GET: 'session', HEAD: 'public', POST: 'public', PUT: 'public', DELETE: 'public' },
    reason: 'a file of a candidate; each other method gives 405 only',
  },
  'apps/console/app/helpdesk/search/route.ts': {
    methods: { POST: 'session' },
    reason: 'the search of the helpdesk',
  },
  'apps/console/app/messages/search/route.ts': {
    methods: { POST: 'session' },
    reason: 'the search of the sent messages',
  },
  'apps/console/app/holds/[drive]/[id]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'the decision of a held application',
  },
  'apps/console/app/master-data/[list]/[code]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'a change of a row of the master data',
  },
  'apps/console/app/master-data/[list]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'a new row of the master data',
  },
  'apps/console/app/master-data/export/route.ts': {
    methods: { GET: 'session' },
    reason: 'the CSV file of the master data',
  },
  'apps/console/app/staff/[id]/[action]/act/route.ts': {
    methods: { POST: 'session' },
    reason: 'an action on a staff account',
  },
};

const HOW_TO_ROUTE =
  'Decide who can call the route handler, then add an entry to ROUTES in ' +
  'packages/repo-tests/src/web-source.test.ts: the file, each exported method with `public` or ' +
  '`session`, and a short reason. A `session` handler of the console reads STAFF_COOKIE and tests it with ' +
  'TOKEN_PATTERN before any call, or uses readContactPost, masterAct or draftAct.';

// The shared functions that check the session for a route handler.
const SHARED_CHECKS: Record<string, string> = {
  readContactPost: 'apps/console/lib/contact-route.server.ts',
  masterAct: 'apps/console/lib/master-act.server.ts',
  draftAct: 'apps/console/lib/draft-act.server.ts',
};

type Handler = ts.FunctionDeclaration;

function isExported(node: ts.HasModifiers): boolean {
  return (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

// The exported methods of a route file. A form that the scan cannot read gives the name 'unknown'.
function handlersOf(tree: ts.SourceFile): Map<string, Handler | undefined> {
  const out = new Map<string, Handler | undefined>();
  const isMethod = (name: string): boolean => HTTP_METHODS.some((method) => method === name);
  for (const node of tree.statements) {
    if (ts.isFunctionDeclaration(node) && isExported(node) && isMethod(node.name?.text ?? '')) {
      out.set(node.name?.text ?? '', node);
    } else if (ts.isVariableStatement(node) && isExported(node)) {
      for (const { name } of node.declarationList.declarations) {
        if (!ts.isIdentifier(name)) out.set('unknown', undefined);
        else if (isMethod(name.text)) out.set(name.text, undefined);
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) out.set('unknown', undefined);
  }
  return out;
}

const flat = (node: ts.Node | undefined): string => (node?.getText() ?? '').replace(/\s+/g, ' ');

function alwaysReturns(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement)) return true;
  const last = ts.isBlock(statement) ? statement.statements.at(-1) : undefined;
  return last !== undefined && alwaysReturns(last);
}

// The position after which a function has a checked session, or undefined when it has no check.
function sessionCheckEnd(fn: Handler): number | undefined {
  const statements = fn.body?.statements ?? [];
  let cookie = false;
  let post: string | undefined;
  for (const statement of statements) {
    if (ts.isVariableStatement(statement)) {
      const declaration = statement.declarationList.declarations[0];
      const value = flat(declaration?.initializer);
      if (flat(declaration?.name) === 'token') {
        cookie = value === 'request.cookies.get(STAFF_COOKIE)?.value';
      }
      if (value.startsWith('await readContactPost(request,')) post = flat(declaration?.name);
    }
    if (ts.isIfStatement(statement) && alwaysReturns(statement.thenStatement)) {
      const test = flat(statement.expression);
      if (cookie && test === 'token === undefined || !TOKEN_PATTERN.test(token)') {
        return statement.end;
      }
      if (post !== undefined && test === `${post} instanceof Response`) return statement.end;
    }
    if (ts.isReturnStatement(statement) && statement.expression !== undefined) {
      const result = statement.expression;
      if (/^(masterAct|draftAct)\(/.test(flat(result))) return statement.end;
      // return post instanceof Response ? post : <the answer for the checked request>
      if (
        ts.isConditionalExpression(result) &&
        post !== undefined &&
        flat(result.condition) === `${post} instanceof Response` &&
        flat(result.whenTrue) === post
      ) {
        return result.whenTrue.end;
      }
    }
  }
  return undefined;
}

// The calls to an API (a function of an API client, or fetch) in a function.
function apiCalls(fn: Handler): ts.CallExpression[] {
  const names = new Set(['fetch']);
  for (const node of fn.getSourceFile().statements) {
    if (
      !ts.isImportDeclaration(node) ||
      !/-api\.server$/.test(flat(node.moduleSpecifier).slice(1, -1))
    ) {
      continue;
    }
    const named = node.importClause?.namedBindings;
    if (named !== undefined && ts.isNamedImports(named)) {
      for (const element of named.elements) names.add(element.name.text);
    }
  }
  return nodesOf(fn)
    .filter((node) => ts.isCallExpression(node))
    .filter((call) => names.has(calledName(call) ?? ''));
}

describe('the route handlers of the web apps', () => {
  const sources = allProductSources('apps/portal', 'apps/console');

  it('TC-R1-35-22 each route handler has an access decision in the fixed list', () => {
    const routes = sources.filter((file) => /\/route\.[cm]?[jt]sx?$/.test(file));
    expect(routes.length).toBeGreaterThanOrEqual(20);
    const found = routes.map((file) => ({
      file,
      methods: [...handlersOf(treeOf(file)).keys()].sort(),
    }));
    const listed = Object.entries(ROUTES)
      .map(([file, { methods }]) => ({ file, methods: Object.keys(methods).sort() }))
      .sort((a, b) => (a.file < b.file ? -1 : 1));
    expect(found, HOW_TO_ROUTE).toEqual(listed);
    for (const { file, methods } of found) expect(methods.length, file).toBeGreaterThan(0);
  });

  it('TC-R1-35-22 there is no other kind of server entry', () => {
    // A Server Action and a file of the Pages Router answer a request too, with no route.ts.
    const actions = sources.filter((file) =>
      nodesOf(treeOf(file)).some((n) => ts.isStringLiteral(n) && n.text === 'use server'),
    );
    expect(actions, HOW_TO_ROUTE).toEqual([]);
    for (const app of APPS) {
      for (const dir of ['pages', 'src', 'middleware.ts']) {
        expect(existsSync(join(repoRoot, 'apps', app, dir)), `apps/${app}/${dir}`).toBe(false);
      }
    }
  });

  it.each(
    Object.entries(ROUTES).flatMap(([file, { methods }]) =>
      Object.entries(methods).map(([method, access]) => ({ file, method, access })),
    ),
  )('TC-R1-35-22 $method of $file keeps its decision: $access', ({ file, method, access }) => {
    const handler = handlersOf(treeOf(file)).get(method);
    if (handler === undefined) throw new Error(`${file}: ${method} is not a function declaration`);
    const calls = apiCalls(handler);
    if (access === 'public') {
      expect(calls.map(flat), 'a public handler calls no API').toEqual([]);
      expect(flat(handler)).not.toMatch(/cookies|_COOKIE/);
      return;
    }
    const end = sessionCheckEnd(handler);
    if (end === undefined) throw new Error(`${file}: ${method} does not check the session`);
    expect(
      calls.filter((call) => call.getStart() < end).map(flat),
      'no call before the check of the session',
    ).toEqual([]);
  });

  it.each(Object.entries(SHARED_CHECKS))(
    'TC-R1-35-22 the shared function %s checks the session first',
    (name, file) => {
      const fn = treeOf(file).statements.find(
        (node): node is Handler => ts.isFunctionDeclaration(node) && node.name?.text === name,
      );
      if (fn === undefined) throw new Error(`${file}: no function ${name}`);
      const end = sessionCheckEnd(fn);
      if (end === undefined) throw new Error(`${file}: ${name} does not check the session`);
      expect(apiCalls(fn).filter((call) => call.getStart() < end)).toEqual([]);
    },
  );

  it('TC-R1-35-22 (checks) the check finds a handler with no session check', () => {
    const handler = (body: string): Handler => {
      const tree = parseText('route.ts', `export async function GET(request) { ${body} }`);
      const fn = handlersOf(tree).get('GET');
      if (fn === undefined) throw new Error('no handler');
      return fn;
    };
    const read = 'const token = request.cookies.get(STAFF_COOKIE)?.value;';
    const guard = 'if (token === undefined || !TOKEN_PATTERN.test(token)) return seeOther(page);';
    expect(sessionCheckEnd(handler(`${read} ${guard} return list(token);`))).toBeGreaterThan(0);
    expect(sessionCheckEnd(handler(`${read} return list(token);`))).toBeUndefined();
    expect(sessionCheckEnd(handler(`const token = 'a'; ${guard}`))).toBeUndefined();
    expect(
      sessionCheckEnd(handler(`${read} ${guard.replace('return seeOther(page)', 'log(page)')}`)),
    ).toBeUndefined();
    expect(
      sessionCheckEnd(handler('const post = await readContactPost(request, ok);')),
    ).toBeUndefined();
    expect(apiCalls(handler('return fetch(url);'))).toHaveLength(1);
    expect([...handlersOf(parseText('route.ts', "export * from './other';")).keys()]).toEqual([
      'unknown',
    ]);
  });
});

// --- TC-R1-35-25 ------------------------------------------------------------------------------

// The settings that a file reads from process.env. '*' is the whole environment (it goes to a
// loader of the file).
const ENV_READERS: Record<string, string[]> = {
  'apps/portal/app/display/route.ts': ['NODE_ENV'],
  // R1-104: Next.js sets NEXT_RUNTIME. The check of the settings runs only in Node.js.
  'apps/portal/instrumentation.ts': ['NEXT_RUNTIME'],
  // R1-104: the times of the help and policy texts, and the development setting of the drafts.
  // R1-131: the origin of the file store, for the link of the official PDF.
  // R1-144: the folder of the guides "How to apply". R1-151: the setting that shows Bengali.
  'apps/portal/lib/portal-env.ts': [
    'CANDIDATE_API_URL',
    'FILES_S3_PUBLIC_ENDPOINT',
    'GUIDES_DIR',
    'LOGIN_TRUST_SECONDS',
    'NODE_ENV',
    'OTP_MAX_TRIES',
    'OTP_RECIPIENT_DAY_LIMIT',
    'OTP_RECIPIENT_LIMIT',
    'OTP_RECIPIENT_WINDOW_SECONDS',
    'OTP_RESEND_COOLDOWN_SECONDS',
    'OTP_TTL_SECONDS',
    'PORTAL_BENGALI',
    'PORTAL_SHOW_DRAFTS',
    'PUBLIC_DRIVES_COPY_SECONDS',
    'SESSION_ABSOLUTE_SECONDS',
    'SESSION_IDLE_SECONDS',
  ],
  'apps/portal/proxy.ts': ['FILES_S3_PUBLIC_ENDPOINT', 'PORTAL_BENGALI'],
  // R1-144: the command of the guide script reads the one-time code and the path of the browser.
  'apps/portal/guide/cli.ts': ['*', 'PLAYWRIGHT_CHROMIUM_PATH'],
  'apps/console/app/display/route.ts': ['NODE_ENV'],
  'apps/console/app/menu-size/route.ts': ['NODE_ENV'],
  'apps/console/lib/console-env.ts': ['*'],
};
const HOW_TO_ENV =
  'Read a setting in lib/portal-env.ts (portal) or lib/console-env.ts (console) only. For another ' +
  'server file, add it with its settings to ENV_READERS in web-source.test.ts.';

function envReads(tree: ts.SourceFile): string[] {
  const names = new Set<string>();
  for (const node of nodesOf(tree)) {
    if (!ts.isIdentifier(node) || node.text !== 'process') continue;
    const env = node.parent;
    if (!ts.isPropertyAccessExpression(env) || env.expression !== node) {
      // process['env'], const { env } = process, import process from 'node:process'
      if (!ts.isPropertyAccessExpression(env)) names.add('*');
      continue;
    }
    if (env.name.text !== 'env') continue;
    const parent = env.parent;
    const read = ts.isPropertyAccessExpression(parent) && parent.expression === env;
    names.add(read ? parent.name.text : '*');
  }
  if (runtimeImports(tree).some((name) => /^(node:)?process$/.test(name))) names.add('*');
  return [...names].sort();
}

const isFile = (path: string): boolean => {
  const full = join(repoRoot, path);
  return existsSync(full) && statSync(full).isFile();
};

// The source file of an import: a relative path, or an entry of a package of this repository. The
// result is null for an outside package, and undefined for a file with no code (a style sheet).
function resolveImport(from: string, specifier: string): string | null | undefined {
  let base = posix.join(posix.dirname(from), specifier);
  if (specifier.startsWith('@prb/')) {
    const [, name = '', ...sub] = specifier.split('/');
    const { exports } = JSON.parse(text(`packages/${name}/package.json`)) as {
      exports: Record<string, string | { default: string }>;
    };
    const entry = exports[['.', ...sub].join('/')];
    const target = typeof entry === 'string' ? entry : entry?.default;
    if (target === undefined) throw new Error(`${from}: no entry ${specifier}`);
    // The build makes dist/x.js (or dist/src/x.js) from src/x.ts.
    base = posix.join('packages', name, target.replace(/^\.\/dist\/(src\/)?/, 'src/'));
  } else if (!specifier.startsWith('.')) return null;
  const file = [
    base,
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    ...['.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => `${base}${end}`),
  ].find(isFile);
  if (file === undefined) throw new Error(`${from}: cannot find ${specifier}`);
  return /\.[cm]?[jt]sx?$/.test(file) ? file : undefined;
}

// The files that a browser gets: each client component, and each file that it imports, also in a
// package of this repository. The value is the file that imports it. The packages are the outside
// modules.
function clientGraph(dir: string): { files: Map<string, string>; packages: Set<string> } {
  const files = new Map<string, string>();
  const packages = new Set<string>();
  const todo: [string, string][] = allProductSources(dir)
    .filter((file) => {
      const first = treeOf(file).statements[0];
      return (
        first !== undefined &&
        ts.isExpressionStatement(first) &&
        ts.isStringLiteral(first.expression) &&
        first.expression.text === 'use client'
      );
    })
    .map((file) => [file, 'use client']);
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    const [file, from] = next;
    if (files.has(file)) continue;
    files.set(file, from);
    for (const specifier of runtimeImports(treeOf(file))) {
      const target = resolveImport(file, specifier);
      if (target === null) {
        packages.add(specifier === '(unknown)' ? `(unknown) in ${file}` : specifier);
      } else if (target !== undefined) todo.push([target, file]);
    }
  }
  return { files, packages };
}

function isServerFile(file: string): boolean {
  const tree = treeOf(file);
  return (
    /\.server\.[jt]sx?$/.test(file) ||
    /\/(route|proxy)\.[jt]sx?$/.test(file) ||
    runtimeImports(tree).some((name) => name === 'server-only' || name.startsWith('node:')) ||
    envReads(tree).length > 0
  );
}

// The outside modules that the client code can import.
const CLIENT_PACKAGES = /^(react|react-dom|next\/(link|navigation|image)|qrcode|zod)$/;
// R1-153: pdf.js loads from public/pdfjs of our own origin, at the first PDF of the page.
const OWN_ORIGIN_SCRIPT = '(unknown) in apps/portal/components/apply/files/pdf.ts';

describe('the settings of the web apps', () => {
  it('TC-R1-35-25 there is no public setting, and only the files of the fixed list read a setting', () => {
    const files = allProductSources(...WEB);
    expect(files.length).toBeGreaterThan(300);
    const publicPrefix = ['NEXT', 'PUBLIC', ''].join('_');
    expect(files.filter((file) => text(file).includes(publicPrefix))).toEqual([]);
    expect(text('.env.example')).not.toContain(publicPrefix);

    const readers = Object.fromEntries(
      files.map((file) => [file, envReads(treeOf(file))] as const).filter(([, r]) => r.length > 0),
    );
    expect(readers, HOW_TO_ENV).toEqual(ENV_READERS);

    // Next.js puts the values of `env` and `define` of its settings into the client code.
    for (const app of APPS) {
      const names = nodesOf(treeOf(`apps/${app}/next.config.ts`))
        .filter((node) => ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node))
        .map((node) => node.name.getText());
      expect(names).toContain('poweredByHeader');
      for (const name of ['env', 'define', 'publicRuntimeConfig', 'productionBrowserSourceMaps']) {
        expect(names, `next.config.ts of ${app}`).not.toContain(name);
      }
    }
  });

  it.each(['apps/portal', 'apps/console', 'packages/ui'])(
    'TC-R1-35-25 no client component of %s reaches a server file',
    (dir) => {
      const { files, packages } = clientGraph(dir);
      expect(files.size).toBeGreaterThan(15);
      expect(
        [...files]
          .filter(([file]) => isServerFile(file))
          .map(([file, from]) => `${from} -> ${file}`),
      ).toEqual([]);
      expect(
        [...packages]
          .filter((name) => !CLIENT_PACKAGES.test(name) && name !== OWN_ORIGIN_SCRIPT)
          .sort(),
        'A new outside package for the client code: check it, ' +
          'then add it to CLIENT_PACKAGES in web-source.test.ts.',
      ).toEqual([]);
    },
  );

  it('TC-R1-35-25 (checks) the scan finds a read of a setting and a server file', () => {
    const reads = (source: string): string[] => envReads(parseText('sample.ts', source));
    expect(reads('const a = process.env.OTP_HMAC_KEY;')).toEqual(['OTP_HMAC_KEY']);
    expect(reads("const a = process['env'];")).toEqual(['*']);
    expect(reads('const { env } = process;')).toEqual(['*']);
    expect(reads("import { env } from 'node:process';")).toEqual(['*']);
    expect(reads('load(process.env);')).toEqual(['*']);
    expect(reads('process.exit(1);')).toEqual([]);
    expect(isServerFile('apps/portal/lib/candidate-api.server.ts')).toBe(true);
    expect(isServerFile('apps/portal/lib/portal-env.ts')).toBe(true);
    expect(isServerFile('apps/portal/lib/candidate-api.client.ts')).toBe(false);
    // An import of types only is not in the client code.
    const types = "import type { A } from './a';\nimport { type B } from './b';\nimport './c';";
    expect(runtimeImports(parseText('sample.ts', types))).toEqual(['./c']);
  });
});
