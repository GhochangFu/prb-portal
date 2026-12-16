// The check of a document template (design §12.2 rule 2, R1-17 lead decision L3): only the
// placeholders of the fixed field list, no script and no outside link. The check reads the text
// only; it never runs it.
import { DOCUMENT_FIELDS, fieldOf, type FieldSpec } from './fields.js';
import type { TemplateKind, TemplateProblem, TemplateProblemCode } from './types.js';

/** The largest size of a template: the UTF-8 bytes of the HTML plus the CSS. */
export const TEMPLATE_MAX_BYTES = 262_144;

/** A placeholder of the text, with its start and end offsets (end is after the last `}`). */
export type Placeholder = { start: number; end: number } & (
  | { form: 'value'; names: readonly string[] }
  | { form: 'image'; name: string }
  | { form: 'open'; name: string }
  | { form: 'close' }
  | { form: 'bad'; code: 'bad_placeholder' | 'raw_output_not_allowed' }
);

// A name of the form of a field (also `__proto__`): it is looked up, and an unknown name gives
// unknown_field. The field names are ^[a-z][a-z0-9_]*$.
const VALUE = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/;
const IMAGE = /^image\s+([a-z][a-z0-9_]*)$/;
const OPEN = /^#each\s+([a-z][a-z0-9_]*)$/;
const CLOSE = /^\/each$/;

/** The placeholders of a text, in order. */
export function scanPlaceholders(text: string): Placeholder[] {
  const out: Placeholder[] = [];
  let at = text.indexOf('{{');
  while (at !== -1) {
    if (text.startsWith('{{{', at)) {
      const close = text.indexOf('}}}', at + 3);
      const end = close === -1 ? at + 3 : close + 3;
      out.push({ form: 'bad', code: 'raw_output_not_allowed', start: at, end });
      at = text.indexOf('{{', end);
      continue;
    }
    const close = text.indexOf('}}', at + 2);
    if (close === -1) {
      out.push({ form: 'bad', code: 'bad_placeholder', start: at, end: text.length });
      break;
    }
    const end = close + 2;
    const content = text.slice(at + 2, close).trim();
    const image = IMAGE.exec(content);
    const open = OPEN.exec(content);
    if (VALUE.test(content)) out.push({ form: 'value', names: content.split('.'), start: at, end });
    else if (image?.[1] !== undefined) out.push({ form: 'image', name: image[1], start: at, end });
    else if (open?.[1] !== undefined) out.push({ form: 'open', name: open[1], start: at, end });
    else if (CLOSE.test(content)) out.push({ form: 'close', start: at, end });
    else out.push({ form: 'bad', code: 'bad_placeholder', start: at, end });
    at = text.indexOf('{{', end);
  }
  return out;
}

interface Attr {
  name: string;
  nameStart: number;
  value: string | null;
  valueStart: number;
  valueEnd: number;
  quoted: boolean;
}

interface Tag {
  name: string;
  closing: boolean;
  start: number;
  end: number;
  attrs: Attr[];
}

interface Range {
  start: number;
  end: number;
}

const TAG_START = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/y;
const SPACE = /[\s/]/;
const NAME_END = /[\s/>=]/;

/**
 * The tags of an HTML text (a small tokenizer: quoted values can hold `>`). A tag in a comment is a
 * tag too (stricter). The text of a <style> element is CSS, not HTML.
 */
function scanTags(html: string): { tags: Tag[]; styles: Range[] } {
  const tags: Tag[] = [];
  const styles: Range[] = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    TAG_START.lastIndex = lt;
    const match = TAG_START.exec(html);
    if (match === null) {
      i = lt + 1;
      continue;
    }
    const name = (match[2] ?? '').toLowerCase();
    const closing = match[1] === '/';
    const attrs: Attr[] = [];
    let j = lt + match[0].length;
    for (;;) {
      while (j < n && SPACE.test(html.charAt(j))) j++;
      if (j >= n) break;
      if (html.charAt(j) === '>') {
        j++;
        break;
      }
      const nameStart = j;
      j++;
      while (j < n && !NAME_END.test(html.charAt(j))) j++;
      const attr: Attr = {
        name: html.slice(nameStart, j).toLowerCase(),
        nameStart,
        value: null,
        valueStart: j,
        valueEnd: j,
        quoted: false,
      };
      let k = j;
      while (k < n && /\s/.test(html.charAt(k))) k++;
      if (html.charAt(k) === '=') {
        k++;
        while (k < n && /\s/.test(html.charAt(k))) k++;
        const quote = html.charAt(k);
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, k + 1);
          const end = close === -1 ? n : close;
          Object.assign(attr, { value: html.slice(k + 1, end), valueStart: k + 1, valueEnd: end });
          attr.quoted = true;
          j = close === -1 ? n : close + 1;
        } else {
          let e = k;
          while (e < n && !/[\s>]/.test(html.charAt(e))) e++;
          Object.assign(attr, { value: html.slice(k, e), valueStart: k, valueEnd: e });
          j = e;
        }
      }
      attrs.push(attr);
    }
    tags.push({ name, closing, start: lt, end: j, attrs });
    i = j;
    if (!closing && name === 'style') {
      const close = html.toLowerCase().indexOf('</style', j);
      const end = close === -1 ? n : close;
      styles.push({ start: j, end });
      i = end;
    }
  }
  return { tags, styles };
}

const NAMED: Readonly<Record<string, string>> = {
  colon: ':',
  tab: '\t',
  newline: '\n',
  lpar: '(',
  rpar: ')',
  sol: '/',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
};

/** Decodes the HTML character references of an attribute value (numbers and a few names). */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, ref: string) => {
    if (ref.startsWith('#')) {
      const code =
        ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    const name = ref.toLowerCase();
    return Object.hasOwn(NAMED, name) ? (NAMED[name] ?? whole) : whole;
  });
}

const SCRIPT_TAGS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'base',
]);
const URL_ATTRS = new Set([
  'src',
  'srcset',
  'action',
  'formaction',
  'poster',
  'background',
  'ping',
  'data',
  'xlink:href',
  'lowsrc',
  'dynsrc',
]);

type Found = [TemplateProblemCode, number];

/** The problems of a CSS text; each offset is relative to the start of the text. */
function cssProblems(css: string): Found[] {
  const found: Found[] = [];
  const all = (pattern: RegExp, code: TemplateProblemCode): void => {
    for (const match of css.matchAll(pattern)) found.push([code, match.index]);
  };
  all(/expression\s*\(/gi, 'script_not_allowed');
  all(/behavior\s*:/gi, 'script_not_allowed');
  all(/-moz-binding/gi, 'script_not_allowed');
  all(/<\/style/gi, 'script_not_allowed');
  all(/@import/gi, 'outside_link_not_allowed');
  all(/image-set\s*\(\s*['"](?!\s*data:)/gi, 'outside_link_not_allowed');
  for (const match of css.matchAll(/url\s*\(/gi)) {
    const rest = css.slice(match.index + match[0].length);
    if (!/^\s*['"]?\s*data:/i.test(rest)) found.push(['outside_link_not_allowed', match.index]);
  }
  all(/\{\{/g, 'bad_placeholder');
  return found;
}

/** The problems of the attributes and tags of an HTML text. */
function htmlProblems(html: string, tags: readonly Tag[], styles: readonly Range[]): Found[] {
  const found: Found[] = [];
  for (const match of html.matchAll(/\son[a-z]+\s*=/gi)) {
    found.push(['script_not_allowed', match.index + 1]);
  }
  for (const tag of tags) {
    if (tag.closing) continue;
    if (SCRIPT_TAGS.has(tag.name)) found.push(['script_not_allowed', tag.start]);
    if (tag.name === 'meta' && tag.attrs.some((attr) => attr.name === 'http-equiv')) {
      found.push(['script_not_allowed', tag.start]);
    }
    if (tag.name === 'link') found.push(['outside_link_not_allowed', tag.start]);
    for (const attr of tag.attrs) {
      const decoded = decodeEntities(attr.value ?? '');
      if (attr.name.startsWith('on')) found.push(['script_not_allowed', attr.nameStart]);
      // eslint-disable-next-line no-control-regex -- control characters are removed on purpose
      const compact = decoded.replace(/[\s\u0000-\u001f\u007f]/g, '').toLowerCase();
      if (compact.includes('javascript:') || compact.includes('vbscript:')) {
        found.push(['script_not_allowed', attr.nameStart]);
      }
      if (URL_ATTRS.has(attr.name)) found.push(['outside_link_not_allowed', attr.nameStart]);
      if (attr.name === 'href' && !decoded.trim().startsWith('#')) {
        found.push(['outside_link_not_allowed', attr.nameStart]);
      }
      if (attr.name === 'style' && attr.value !== null) {
        // With a character reference, the offsets of the decoded text are not those of the file.
        const exact = decoded === attr.value;
        for (const [code, at] of cssProblems(decoded)) {
          found.push([code, attr.valueStart + (exact ? at : 0)]);
        }
      }
    }
  }
  for (const style of styles) {
    for (const [code, at] of cssProblems(html.slice(style.start, style.end))) {
      found.push([code, style.start + at]);
    }
  }
  return found;
}

/** A placeholder in a tag must be a value in a quoted value of a plain attribute. */
function placeholderPlaceOk(
  placeholder: Placeholder,
  tags: readonly Tag[],
  styles: readonly Range[],
): boolean {
  const inside = (range: Range): boolean =>
    placeholder.start < range.end && placeholder.end > range.start;
  if (styles.some(inside)) return false;
  const tag = tags.find(inside);
  if (tag === undefined) return true;
  const attr = tag.attrs.find(
    (item) =>
      item.quoted && item.valueStart <= placeholder.start && placeholder.end <= item.valueEnd,
  );
  if (attr === undefined || placeholder.form !== 'value') return false;
  // href is a URL attribute too: a fragment link `#...` is allowed as text, but no placeholder.
  return (
    attr.name !== 'style' &&
    attr.name !== 'href' &&
    !attr.name.startsWith('on') &&
    !URL_ATTRS.has(attr.name)
  );
}

interface Block {
  name: string;
  start: number;
  fields: Readonly<Record<string, FieldSpec>> | undefined;
}

/** The problems of the placeholders: the field list and the blocks. */
function placeholderProblems(
  placeholders: readonly Placeholder[],
  top: Readonly<Record<string, FieldSpec>>,
  placeOk: (placeholder: Placeholder) => boolean,
): Found[] {
  const found: Found[] = [];
  const stack: Block[] = [];
  const scope = (): Readonly<Record<string, FieldSpec>> | undefined =>
    stack.length === 0 ? top : stack[stack.length - 1]?.fields;
  for (const placeholder of placeholders) {
    const at = placeholder.start;
    if (placeholder.form === 'bad') {
      found.push([placeholder.code, at]);
      continue;
    }
    const goodPlace = placeOk(placeholder);
    if (!goodPlace) found.push(['bad_placeholder', at]);
    switch (placeholder.form) {
      case 'value': {
        if (!goodPlace) break;
        const code = valueProblem(placeholder.names, stack.length === 0, scope());
        if (code !== null) found.push([code, at]);
        break;
      }
      case 'image': {
        if (!goodPlace) break;
        const spec = fieldOf(scope(), placeholder.name);
        if (spec === undefined) found.push(['unknown_field', at]);
        else if (spec.type !== 'image') found.push(['not_an_image', at]);
        break;
      }
      case 'open': {
        if (stack.length >= 2 || stack.some((block) => block.name === placeholder.name)) {
          found.push(['nested_block_not_allowed', at]);
          stack.push({ name: placeholder.name, start: at, fields: undefined });
          break;
        }
        const spec = fieldOf(scope(), placeholder.name);
        if (spec === undefined) found.push(['unknown_field', at]);
        else if (spec.type !== 'list') found.push(['not_a_list', at]);
        const fields = spec?.type === 'list' ? spec.fields : undefined;
        stack.push({ name: placeholder.name, start: at, fields });
        break;
      }
      case 'close':
        if (stack.pop() === undefined) found.push(['block_not_open', at]);
        break;
    }
  }
  for (const block of stack) found.push(['block_not_closed', block.start]);
  return found;
}

function valueProblem(
  names: readonly string[],
  outside: boolean,
  fields: Readonly<Record<string, FieldSpec>> | undefined,
): TemplateProblemCode | null {
  const [first = '', second] = names;
  let spec: FieldSpec | undefined;
  if (names.length > 2) spec = undefined;
  else if (second === undefined) spec = fieldOf(fields, first);
  else if (first === 'this') spec = outside ? undefined : fieldOf(fields, second);
  else if (outside) {
    const group = fieldOf(fields, first);
    spec = group?.type === 'group' ? fieldOf(group.fields, second) : undefined;
  }
  if (spec === undefined) return 'unknown_field';
  if (spec.type === 'image') return 'not_an_image';
  return spec.type === 'text' ? null : 'unknown_field';
}

/** 'html:<line>:<column>' of an offset (both from 1, the column in UTF-16 code units). */
function pathOf(source: 'html' | 'css', text: string, offset: number): string {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - (before.lastIndexOf('\n') + 1) + 1;
  return `${source}:${String(line)}:${String(column)}`;
}

/** The problems of a template; [] for a valid template. */
export function checkTemplate(input: {
  kind: TemplateKind;
  html: string;
  css: string;
}): TemplateProblem[] {
  const { html, css } = input;
  if (html.trim() === '') return [{ code: 'template_empty', path: 'html:1:1' }];
  if (Buffer.byteLength(html, 'utf8') + Buffer.byteLength(css, 'utf8') > TEMPLATE_MAX_BYTES) {
    return [{ code: 'template_too_large', path: 'html:1:1' }];
  }
  const { tags, styles } = scanTags(html);
  const placeholders = scanPlaceholders(html);
  const fromHtml = [
    ...placeholderProblems(placeholders, DOCUMENT_FIELDS[input.kind], (placeholder) =>
      placeholderPlaceOk(placeholder, tags, styles),
    ),
    ...htmlProblems(html, tags, styles),
  ].sort((a, b) => a[1] - b[1]);
  const problems = [
    ...fromHtml.map(([code, at]) => ({ code, path: pathOf('html', html, at) })),
    ...cssProblems(css)
      .sort((a, b) => a[1] - b[1])
      .map(([code, at]) => ({ code, path: pathOf('css', css, at) })),
  ];
  const seen = new Set<string>();
  return problems.filter((problem) => {
    const key = `${problem.code} ${problem.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
