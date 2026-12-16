// The renderer of a document template (R1-17 lead decision L3). Each value is HTML-escaped. The
// output is made in 1 pass over the template, so a value is never read as a placeholder. The
// renderer never logs, and an error holds a code and a field name only, never a value.
import { checkTemplate, scanPlaceholders, type Placeholder } from './check.js';
import { DOCUMENT_FIELDS, fieldOf, type FieldSpec } from './fields.js';
import type { TemplateData, TemplateKind } from './types.js';

export type TemplateErrorCode =
  'invalid_template' | 'missing_value' | 'unknown_field' | 'bad_value' | 'bad_image';

/** The message is the code. `field` is a field name, never a value. */
export class TemplateError extends Error {
  readonly code: TemplateErrorCode;
  readonly field: string;

  constructor(code: TemplateErrorCode, field: string) {
    super(code);
    this.name = 'TemplateError';
    this.code = code;
    this.field = field;
  }
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes & < > " ' and changes nothing else (no normalization, no trim). */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

type Fields = Readonly<Record<string, FieldSpec>>;
type Values = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Values {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Uint8Array)
  );
}

function isJpeg(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array &&
    value.length >= 3 &&
    value[0] === 0xff &&
    value[1] === 0xd8 &&
    value[2] === 0xff
  );
}

/** Checks the keys and the types of the values. A missing value is checked where it is used. */
function checkValues(values: Values, fields: Fields, prefix: string): void {
  for (const key of Object.keys(values)) {
    const field = prefix + key;
    const spec = fieldOf(fields, key);
    if (spec === undefined) throw new TemplateError('unknown_field', field);
    const value = values[key];
    if (value === null || value === undefined) continue;
    switch (spec.type) {
      case 'text':
        if (typeof value !== 'string') throw new TemplateError('bad_value', field);
        break;
      case 'image':
        if (!isJpeg(value)) throw new TemplateError('bad_image', field);
        break;
      case 'list':
        if (!Array.isArray(value)) throw new TemplateError('bad_value', field);
        for (const item of value as unknown[]) {
          if (!isRecord(item)) throw new TemplateError('bad_value', field);
          checkValues(item, spec.fields ?? {}, `${field}.`);
        }
        break;
      case 'group':
        if (!isRecord(value)) throw new TemplateError('bad_value', field);
        for (const name of Object.keys(value)) {
          if (fieldOf(spec.fields, name) === undefined) {
            throw new TemplateError('unknown_field', `${field}.${name}`);
          }
          if (typeof value[name] !== 'string') {
            throw new TemplateError('bad_value', `${field}.${name}`);
          }
        }
        break;
    }
  }
}

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'placeholder'; placeholder: Placeholder }
  | { kind: 'block'; name: string; children: Node[] };

/** The tree of a checked template. */
function treeOf(html: string): Node[] {
  const root: Node[] = [];
  const stack: Node[][] = [root];
  let at = 0;
  for (const placeholder of scanPlaceholders(html)) {
    const current = stack[stack.length - 1] ?? root;
    if (placeholder.start > at)
      current.push({ kind: 'text', text: html.slice(at, placeholder.start) });
    at = placeholder.end;
    if (placeholder.form === 'open') {
      const block: Node = { kind: 'block', name: placeholder.name, children: [] };
      current.push(block);
      stack.push(block.children);
    } else if (placeholder.form === 'close') {
      stack.pop();
    } else {
      current.push({ kind: 'placeholder', placeholder });
    }
  }
  if (at < html.length) root.push({ kind: 'text', text: html.slice(at) });
  return root;
}

interface Scope {
  fields: Fields;
  values: Values;
  /** The name of the list of the block and a dot, or '' outside a block. */
  prefix: string;
}

function missing(spec: FieldSpec | undefined, field: string): string {
  if (spec?.required === true) throw new TemplateError('missing_value', field);
  return '';
}

function textOf(spec: FieldSpec | undefined, value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') return missing(spec, field);
  return escapeHtml(value);
}

function renderValue(names: readonly string[], scope: Scope, top: Scope): string {
  const [first = '', second] = names;
  if (second === undefined || first === 'this') {
    const name = second ?? first;
    return textOf(fieldOf(scope.fields, name), scope.values[name], scope.prefix + name);
  }
  // A key of a group (only outside a block).
  const group = fieldOf(top.fields, first);
  const value = top.values[first];
  if (!isRecord(value)) return missing(group, first);
  return textOf(fieldOf(group?.fields, second), value[second], `${first}.${second}`);
}

function renderNodes(nodes: readonly Node[], scope: Scope, top: Scope): string {
  let out = '';
  for (const node of nodes) {
    if (node.kind === 'text') {
      out += node.text;
    } else if (node.kind === 'block') {
      const spec = fieldOf(scope.fields, node.name);
      const field = scope.prefix + node.name;
      const items = scope.values[node.name];
      if (!Array.isArray(items)) {
        out += missing(spec, field);
        continue;
      }
      for (const item of items as Values[]) {
        out += renderNodes(
          node.children,
          { fields: spec?.fields ?? {}, values: item, prefix: `${field}.` },
          top,
        );
      }
    } else {
      const placeholder = node.placeholder;
      if (placeholder.form === 'value') {
        out += renderValue(placeholder.names, scope, top);
      } else if (placeholder.form === 'image') {
        const value = scope.values[placeholder.name];
        if (!isJpeg(value)) {
          out += missing(fieldOf(scope.fields, placeholder.name), placeholder.name);
          continue;
        }
        out += `<img src="data:image/jpeg;base64,${Buffer.from(value).toString('base64')}" alt="">`;
      }
    }
  }
  return out;
}

/** The HTML of the body. Throws TemplateError. It never logs. */
export function renderTemplate(
  template: { kind: TemplateKind; html: string; css: string },
  data: TemplateData,
): string {
  if (checkTemplate(template).length > 0) throw new TemplateError('invalid_template', '');
  const fields = DOCUMENT_FIELDS[template.kind];
  const values = data as Values;
  checkValues(values, fields, '');
  const top: Scope = { fields, values, prefix: '' };
  return renderNodes(treeOf(template.html), top, top);
}
