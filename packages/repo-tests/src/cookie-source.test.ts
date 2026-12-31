// R1-35: the flags of the cookies. Only the files of a fixed list set a cookie, and each cookie
// text has HttpOnly, Secure and SameSite: in the file, or from the shared builder of @prb/http.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  allProductSources,
  calledName,
  filesWith,
  constValue,
  literalText,
  nodesOf,
  parseText,
  treeOf,
} from './security-sources.js';
import { text } from './sources.js';

// writes: the file has a cookie text of its own. builds: it uses the shared builder. passes: it
// sends the text that the named function made.
type Decision = { kind: 'writes' | 'builds' } | { kind: 'passes'; from: string };

const COOKIE_FILES: Record<string, Decision & { reason: string }> = {
  'packages/http/src/cookies.ts': { kind: 'writes', reason: 'the shared builder cookieText' },
  'packages/ui/src/text/display.ts': { kind: 'writes', reason: 'the theme and the text size' },
  'apps/console/proxy.ts': { kind: 'writes', reason: 'clears the staff session' },
  'packages/bot-check/src/enforce.ts': { kind: 'builds', reason: 'the device of the bot check' },
  'apps/api/src/account/password/password.controller.ts': {
    kind: 'builds',
    reason: 'the trusted device after a password change',
  },
  'apps/api/src/account/registration/registration.controller.ts': {
    kind: 'builds',
    reason: 'the session after a registration',
  },
  'apps/api/src/account/session/session-cookie.ts': { kind: 'builds', reason: 'a new session' },
  'apps/api/src/account/session/session.controller.ts': {
    kind: 'builds',
    reason: 'the log in and the log out',
  },
  'apps/api/src/staff/me/me.controller.ts': { kind: 'builds', reason: 'a staff password change' },
  'apps/api/src/staff/session/enrolment.controller.ts': {
    kind: 'builds',
    reason: 'the session after the set-up of the second factor',
  },
  'apps/api/src/staff/session/staff-session.controller.ts': {
    kind: 'builds',
    reason: 'the staff log in and log out',
  },
  'apps/api/src/account/bot-check.gate.ts': {
    kind: 'passes',
    from: 'enforceBotCheck',
    reason: 'the device cookie of @prb/bot-check',
  },
  'apps/otp/src/otp/otp.controller.ts': {
    kind: 'passes',
    from: 'enforceBotCheck',
    reason: 'the device cookie of @prb/bot-check',
  },
  'apps/portal/app/display/route.ts': {
    kind: 'passes',
    from: 'resolveDisplayPost',
    reason: 'the display cookies of @prb/ui',
  },
  'apps/console/app/display/route.ts': {
    kind: 'passes',
    from: 'resolveDisplayPost',
    reason: 'the display cookies of @prb/ui',
  },
  'apps/console/app/menu-size/route.ts': {
    kind: 'passes',
    from: 'resolveMenuSizePost',
    reason: 'the size of the side menu of the console',
  },
};

const HOW_TO =
  'A new file that sets a cookie: use cookieText of @prb/http, and add the file with its kind and ' +
  'reason to COOKIE_FILES in cookie-source.test.ts.';

// The shared builders: trustCookieText calls cookieText (checked below).
const BUILDERS = ['cookieText', 'trustCookieText'];
const COOKIE_ATTRIBUTE = /;\s*(HttpOnly|Secure|SameSite\s*=|Path\s*=|Max-Age\s*=)/i;

// Each hit of cookieSets, COOKIE_ATTRIBUTE and otherSets has one of these words.
const COOKIE_WORDS = /cookie|;\s*(HttpOnly|Secure|SameSite|Path|Max-Age)/i;

// The cookie text that a call sets, for each call of the file that sets a cookie.
function cookieSets(tree: ts.SourceFile): (ts.Expression | undefined)[] {
  const out: (ts.Expression | undefined)[] = [];
  for (const node of nodesOf(tree)) {
    if (!ts.isCallExpression(node)) continue;
    const name = calledName(node);
    const header = node.arguments[0];
    if (header !== undefined && literalText(header)?.toLowerCase() === 'set-cookie') {
      // A read of the header of an answer is not a write.
      if (!['get', 'getSetCookie', 'getHeader', 'has', 'delete'].includes(name ?? '')) {
        out.push(node.arguments[1]);
      }
    } else if (name === 'setCookie') out.push(node.arguments[0]);
  }
  return out;
}

// The other ways to set a cookie. No file may use them: they do not go through the builder.
function otherSets(tree: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const node of nodesOf(tree)) {
    if (ts.isPropertyAccessExpression(node) && node.getText(tree) === 'document.cookie') {
      out.push('document.cookie');
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const owner = node.expression.expression.getText(tree);
      const name = node.expression.name.text;
      if (['cookie', 'clearCookie'].includes(name)) out.push(`.${name}()`);
      if (['set', 'delete'].includes(name) && /cookies(\(\)\)?)?$|cookieStore$/i.test(owner)) {
        out.push(`cookies.${name}()`);
      }
    }
    // An object of headers: { 'Set-Cookie': text }.
    if (ts.isPropertyAssignment(node) && /^['"]?set-cookie['"]?$/i.test(node.name.getText(tree))) {
      out.push("{ 'Set-Cookie': ... }");
    }
  }
  return out;
}

function hasFlags(cookie: string): boolean {
  return /;\s*HttpOnly\b/.test(cookie) && /;\s*SameSite=(Strict|Lax)\b/.test(cookie);
}

// true for a template that has all flags. The flag Secure can be in an expression of the template
// (the display cookies of a local http server have no Secure).
function isCookieTextWithFlags(node: ts.Node): boolean {
  const fixed = literalText(node);
  if (fixed === undefined || !hasFlags(fixed)) return false;
  return literalTextsBelow(node).some((part) => /;\s*Secure\b/.test(part));
}

function literalTextsBelow(node: ts.Node): string[] {
  return nodesOf(node).flatMap((next) => literalText(next) ?? []);
}

// true when each value that the expression can have is a text of a builder or has all flags.
function isGood(tree: ts.SourceFile, value: ts.Expression | undefined, depth = 0): boolean {
  if (value === undefined || depth > 5) return false;
  if (ts.isParenthesizedExpression(value)) return isGood(tree, value.expression, depth + 1);
  if (ts.isConditionalExpression(value)) {
    return isGood(tree, value.whenTrue, depth + 1) && isGood(tree, value.whenFalse, depth + 1);
  }
  if (ts.isCallExpression(value)) return BUILDERS.includes(calledName(value) ?? '');
  if (ts.isIdentifier(value)) return isGood(tree, constValue(tree, value.text), depth + 1);
  return isCookieTextWithFlags(value);
}

describe('the source of the cookies', () => {
  const products = allProductSources();

  it('TC-R1-35-20 only the files of the fixed list set a cookie', () => {
    expect(products.length).toBeGreaterThan(500);
    const candidates = filesWith(products, COOKIE_WORDS);
    const files = candidates.filter(
      (file) =>
        cookieSets(treeOf(file)).length > 0 ||
        literalTextsBelow(treeOf(file)).some((part) => COOKIE_ATTRIBUTE.test(part)),
    );
    expect(files, HOW_TO).toEqual(Object.keys(COOKIE_FILES).sort());
    expect(
      candidates.flatMap((file) => otherSets(treeOf(file)).map((use) => `${file}: ${use}`)),
      HOW_TO,
    ).toEqual([]);
  });

  it.each(Object.entries(COOKIE_FILES))(
    'TC-R1-35-20 the cookies of %s have their flags',
    (file, decision) => {
      const tree = treeOf(file);
      const sets = cookieSets(tree);
      // Each text of the file that looks like a cookie has all flags, in each kind of file.
      const texts = nodesOf(tree).filter((node) => /;\s*Path=\//.test(literalText(node) ?? ''));
      for (const node of texts) expect(isCookieTextWithFlags(node), node.getText(tree)).toBe(true);

      if (decision.kind === 'writes') expect(texts.length).toBeGreaterThan(0);
      if (decision.kind === 'builds') expect(sets.length).toBeGreaterThan(0);
      if (decision.kind === 'passes') {
        const from = decision.from;
        expect(sets.length).toBeGreaterThan(0);
        // The import can have another name in the file.
        const imported = nodesOf(tree).some(
          (node) => ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === from,
        );
        expect(imported, `${file} imports ${from}`).toBe(true);
        for (const value of sets) expect(value !== undefined && ts.isIdentifier(value)).toBe(true);
        return;
      }
      for (const value of sets) {
        expect(isGood(tree, value), value?.getText(tree) ?? 'no value').toBe(true);
      }
    },
  );

  it('TC-R1-35-20 (builders) the trust cookie uses cookieText, and the web apps set Secure in production', () => {
    const trust = 'apps/api/src/common/login-trust/trust-cookie.ts';
    const builder = nodesOf(treeOf(trust)).find(
      (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'trustCookieText',
    );
    expect(builder?.getText()).toContain('return cookieText(');
    for (const file of [trust, 'packages/bot-check/src/enforce.ts']) {
      expect(text(file)).toMatch(/import \{[^}]*\bcookieText\b[^}]*\} from '@prb\/http'/);
    }
    for (const app of ['portal', 'console']) {
      expect(text(`apps/${app}/app/display/route.ts`)).toContain(
        "{ secure: process.env.NODE_ENV === 'production' }",
      );
    }
  });

  it('TC-R1-35-20 (checks) the scan finds each kind of problem', () => {
    const tree = (source: string): ts.SourceFile => parseText('sample.ts', source);
    const good = (source: string): boolean[] => {
      const sample = tree(source);
      return cookieSets(sample).map((value) => isGood(sample, value));
    };
    expect(good("res.append('Set-Cookie', cookieText(NAME, token));")).toEqual([true]);
    expect(good("res.append('set-cookie', `${n}=${v}; Path=/; HttpOnly; Secure`);")).toEqual([
      false,
    ]);
    expect(good("res.append('Set-Cookie', ok ? cookieText(NAME, token) : other);")).toEqual([
      false,
    ]);
    expect(
      good("const c = `a=; Path=/; HttpOnly; Secure; SameSite=Strict`; h.set('Set-Cookie', c);"),
    ).toEqual([true]);
    expect(good("response.headers.get('set-cookie');")).toEqual([]);
    expect(otherSets(tree("res.cookie('a', token);"))).toEqual(['.cookie()']);
    expect(otherSets(tree("(await cookies()).set('a', token);"))).toEqual(['cookies.set()']);
    expect(otherSets(tree("response.cookies.set('a', token);"))).toEqual(['cookies.set()']);
    expect(otherSets(tree('document.cookie = text;'))).toEqual(['document.cookie']);
    expect(otherSets(tree("const h = { 'Set-Cookie': text };"))).toEqual(["{ 'Set-Cookie': ... }"]);
  });
});
