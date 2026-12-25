// The product files of all apps and packages, and small readers of their syntax tree, for the
// security source tests of R1-35. The tree has no comments, so a comment never gives a hit.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { repoRoot } from './paths.js';
import { text } from './sources.js';

// The files of git and the new files that git does not ignore, relative to the repository root.
export function repoFiles(...dirs: string[]): string[] {
  const out = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...dirs],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return [...new Set(out.split('\0'))]
    .filter((file) => file !== '' && existsSync(join(repoRoot, file)))
    .sort();
}

const CODE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|\.d\.ts$|\/(vitest|playwright)[^/]*\.config\.ts$/;
const TEST_FOLDER = /\/(test|e2e|test-support|public)\//;
const TEST_PACKAGE = /^packages\/(repo-tests|test-world|testing)\//;

export function isProductSource(file: string): boolean {
  return (
    CODE_FILE.test(file) &&
    !TEST_FILE.test(file) &&
    !TEST_FOLDER.test(file) &&
    !TEST_PACKAGE.test(file)
  );
}

// The product code of all apps and packages (or of the given folders), with no test file.
export function allProductSources(...dirs: string[]): string[] {
  return repoFiles(...(dirs.length === 0 ? ['apps', 'packages'] : dirs)).filter(isProductSource);
}

export function parseText(file: string, source: string): ts.SourceFile {
  const kind = /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

const trees = new Map<string, ts.SourceFile>();

export function treeOf(file: string): ts.SourceFile {
  let tree = trees.get(file);
  if (tree === undefined) {
    tree = parseText(file, text(file));
    trees.set(file, tree);
  }
  return tree;
}

// The files whose text has a word of the pattern. The parse of all files takes long on a busy
// machine, so a scan gives the words without which it cannot have a hit, and parses only these files.
export function filesWith(files: readonly string[], words: RegExp): string[] {
  return files.filter((file) => words.test(text(file)));
}

// The node and each node below it, in the order of the text.
export function nodesOf(node: ts.Node): ts.Node[] {
  const out: ts.Node[] = [];
  const visit = (next: ts.Node): void => {
    out.push(next);
    ts.forEachChild(next, visit);
  };
  visit(node);
  return out;
}

// The fixed text of a string or of a template. An expression in a template becomes ${}.
export function literalText(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => '${}' + span.literal.text).join('');
  }
  return undefined;
}

// Each fixed text of a file. The text of JSX is a text too.
export function literalTexts(node: ts.Node): string[] {
  return nodesOf(node).flatMap((next) => {
    const value = ts.isJsxText(next) ? next.text : literalText(next);
    return value === undefined ? [] : [value];
  });
}

// The last name of the called function: 'query' for pool.query(...), 'fetch' for fetch(...).
export function calledName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return ts.isIdentifier(callee) ? callee.text : undefined;
}

// The value of a const with the name in the file, or undefined.
export function constValue(tree: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const node of nodesOf(tree)) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      return node.initializer;
    }
  }
  return undefined;
}

// The modules that a file imports at run time. An import of types only is gone after the compile.
export function runtimeImports(tree: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const node of nodesOf(tree)) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const typesOnly =
        clause !== undefined &&
        (clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
          (clause.name === undefined &&
            named !== undefined &&
            ts.isNamedImports(named) &&
            named.elements.length > 0 &&
            named.elements.every((element) => element.isTypeOnly)));
      if (!typesOnly) out.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      if (!node.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
        out.push(node.moduleSpecifier.text);
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const target = node.arguments[0];
      out.push(target === undefined ? '(unknown)' : (literalText(target) ?? '(unknown)'));
    }
  }
  return out;
}
