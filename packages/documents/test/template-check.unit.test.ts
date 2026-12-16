import { describe, expect, it } from 'vitest';
import { checkTemplate, TEMPLATE_MAX_BYTES } from '../src/template/check.js';
import { DOCUMENT_FIELDS, type FieldSpec } from '../src/template/fields.js';
import type { TemplateProblem } from '../src/template/types.js';

const KIND = 'application_pdf' as const;

function check(html: string, css = ''): TemplateProblem[] {
  return checkTemplate({ kind: KIND, html, css });
}

function codes(problems: TemplateProblem[]): string[] {
  return problems.map((problem) => problem.code);
}

/** A valid template with a link in the page, a style attribute and a block. */
const VALID_HTML = [
  '<h1 class="t" style="color: black">{{label.title}}</h1>',
  '<p><a href="#declarations">{{name}}</a></p>',
  '<div>{{image photo}}</div>',
  '<ol id="declarations">{{#each declarations}}<li>{{text}}</li>{{/each}}</ol>',
].join('\n');
const VALID_CSS = "body { font-family: 'Noto Sans Bengali', sans-serif; }\n.t { margin: 0; }";

describe('checkTemplate', () => {
  it('TC-R1-17-03 finds each bad block', () => {
    expect(check('<ol>{{#each declarations}}<li>{{text}}</li>')).toEqual([
      { code: 'block_not_closed', path: 'html:1:5' },
    ]);
    expect(check('<p>x</p>\n  {{/each}}')).toEqual([{ code: 'block_not_open', path: 'html:2:3' }]);
    expect(check('{{#each name}}{{/each}}')).toEqual([{ code: 'not_a_list', path: 'html:1:1' }]);
    expect(check('<p>{{text}}</p>')).toEqual([{ code: 'unknown_field', path: 'html:1:4' }]);
    expect(check('{{#each declarations}}{{#each declarations}}{{/each}}{{/each}}')).toEqual([
      { code: 'nested_block_not_allowed', path: 'html:1:23' },
    ]);
    // 1 block of a list field of the item is valid (P4); a third level is not.
    expect(
      check('{{#each sections}}{{title}}{{#each rows}}{{label}}{{this.value}}{{/each}}{{/each}}'),
    ).toEqual([]);
    expect(
      codes(check('{{#each sections}}{{#each rows}}{{#each rows}}{{/each}}{{/each}}{{/each}}')),
    ).toEqual(['nested_block_not_allowed']);
    // Inside a block, a name is a field of the item only.
    expect(codes(check('{{#each declarations}}{{name}}{{/each}}'))).toEqual(['unknown_field']);
    expect(codes(check('{{#each sections}}{{#each declarations}}{{/each}}{{/each}}'))).toEqual([
      'unknown_field',
    ]);
    expect(codes(check('{{#each sections}}{{#each title}}{{/each}}{{/each}}'))).toEqual([
      'not_a_list',
    ]);
    expect(codes(check('{{#each nothing}}{{/each}}'))).toEqual(['unknown_field']);
    expect(codes(check('{{this.name}}'))).toEqual(['unknown_field']);
    expect(codes(check('{{#each declarations}}{{image photo}}{{/each}}'))).toEqual([
      'unknown_field',
    ]);
    expect(codes(check('{{#each declarations}}{{image text}}{{/each}}'))).toEqual(['not_an_image']);
  });

  it('TC-R1-17-04 accepts only the fixed field list', () => {
    expect(check('<p>{{ name }}</p>')).toEqual([]);
    expect(check('<p>{{label.title}}</p>')).toEqual([]);
    for (const name of ['aadhaar', 'password', '__proto__', 'constructor', 'name.length']) {
      expect(check(`<p>{{${name}}}</p>`)).toEqual([{ code: 'unknown_field', path: 'html:1:4' }]);
    }
    for (const name of ['label.nothing', 'label.__proto__', 'sections', 'label', 'x.y']) {
      expect(codes(check(`<p>{{${name}}}</p>`))).toEqual(['unknown_field']);
    }
    for (const text of ['{{name | upper}}', '{{> partial}}', '{{!comment}}', '{{}}', '{{name']) {
      expect(check(`<p>${text}</p>`)).toEqual([{ code: 'bad_placeholder', path: 'html:1:4' }]);
    }
    expect(check('<p>{{{name}}}</p>')).toEqual([
      { code: 'raw_output_not_allowed', path: 'html:1:4' },
    ]);
    expect(check('<p>{{photo}}</p>')).toEqual([{ code: 'not_an_image', path: 'html:1:4' }]);
    expect(check('<p>{{image name}}</p>')).toEqual([{ code: 'not_an_image', path: 'html:1:4' }]);
    expect(check('<p>{{image nothing}}</p>')).toEqual([
      { code: 'unknown_field', path: 'html:1:4' },
    ]);

    const forbidden = /aadhaar|password|token|key|secret/i;
    const walk = (fields: Readonly<Record<string, FieldSpec>>): void => {
      for (const [name, spec] of Object.entries(fields)) {
        expect(name).not.toMatch(forbidden);
        if (spec.fields !== undefined) walk(spec.fields);
      }
    };
    walk(DOCUMENT_FIELDS.application_pdf);
  });

  it('TC-R1-17-04 refuses a placeholder that can leave its place in a tag', () => {
    expect(check('<p title="{{name}}">x</p>')).toEqual([]);
    // A URL attribute (href, src) and an on* attribute: refused (the Then of TC-R1-17-04, F6).
    expect(codes(check('<a href="#{{name}}">x</a>'))).toContain('bad_placeholder');
    expect(codes(check('<img src="{{name}}" alt="">'))).toContain('bad_placeholder');
    expect(codes(check('<p onclick="{{name}}">x</p>'))).toContain('bad_placeholder');
    expect(check('<p title={{name}}>x</p>')).toEqual([
      { code: 'bad_placeholder', path: 'html:1:10' },
    ]);
    expect(codes(check('<p {{name}}>x</p>'))).toEqual(['bad_placeholder']);
    expect(codes(check('<p style="color: {{name}}">x</p>'))).toEqual(['bad_placeholder']);
    expect(codes(check('<p title="{{image photo}}">x</p>'))).toEqual(['bad_placeholder']);
    expect(codes(check('<style>p { color: {{name}} }</style>'))).toEqual(['bad_placeholder']);
    expect(check('<p>x</p>', 'p { content: "{{name}}"; }')).toEqual([
      { code: 'bad_placeholder', path: 'css:1:15' },
    ]);
  });

  it('TC-R1-17-05 refuses script', () => {
    expect(check(VALID_HTML, VALID_CSS)).toEqual([]);
    const htmlChanges: [string, string][] = [
      ['<script>x</script>', 'html:5:1'],
      ['<SCRIPT type="module">x</SCRIPT>', 'html:5:1'],
      ['<svg><script>x</script></svg>', 'html:5:6'],
      ['<img onerror="x">', 'html:5:6'],
      ['<body ONLOAD = "x">', 'html:5:7'],
      ['<a href="javascript:x">y</a>', 'html:5:4'],
      ['<a href="jav&#x61;script:x">y</a>', 'html:5:4'],
      ['<a href="  JavaScript:x">y</a>', 'html:5:4'],
      ['<iframe></iframe>', 'html:5:1'],
      ['<object></object>', 'html:5:1'],
      ['<embed>', 'html:5:1'],
      ['<form></form>', 'html:5:1'],
      ['<base href="/">', 'html:5:1'],
      ['<meta http-equiv="refresh">', 'html:5:1'],
    ];
    for (const [change, path] of htmlChanges) {
      const problems = check(`${VALID_HTML}\n${change}`, VALID_CSS);
      expect(problems, change).toContainEqual({ code: 'script_not_allowed', path });
    }
    const cssChanges: [string, string][] = [
      ['p { width: expression(x); }', 'css:3:12'],
      ['p { behavior: url(x.htc); }', 'css:3:5'],
    ];
    for (const [change, path] of cssChanges) {
      const problems = check(VALID_HTML, `${VALID_CSS}\n${change}`);
      expect(problems, change).toContainEqual({ code: 'script_not_allowed', path });
    }
    // The same rules in a style attribute and in a <style> text; the end of the CSS text.
    expect(codes(check('<p style="width: expression(x)">x</p>'))).toEqual(['script_not_allowed']);
    expect(codes(check('<style>p { -moz-binding: none; }</style>'))).toEqual([
      'script_not_allowed',
    ]);
    expect(codes(check('<p>x</p>', 'p { color: red; } </style><p>'))).toEqual([
      'script_not_allowed',
    ]);
    expect(codes(check('<a href="j&#x0A;ava&Tab;script&colon;x">y</a>'))).toContain(
      'script_not_allowed',
    );
  });

  it('TC-R1-17-06 refuses an outside link', () => {
    const htmlChanges = [
      '<a href="https://x.example">y</a>',
      '<img src="http://x.example/a.png">',
      '<img src="//x.example/a.png">',
      '<img srcset="a.png 1x, https://x.example/b.png 2x">',
      '<link rel="stylesheet" href="https://x.example/a.css">',
      '<a href="mailto:a@example.test">y</a>',
      '<img src="file:///etc/passwd">',
    ];
    for (const change of htmlChanges) {
      expect(codes(check(`${VALID_HTML}\n${change}`, VALID_CSS)), change).toContain(
        'outside_link_not_allowed',
      );
    }
    const cssChanges: [string, string][] = [
      ['@import url(https://x.example/a.css);', 'css:3:1'],
      ['@import "a.css";', 'css:3:1'],
      ['@font-face { src: url(https://fonts.gstatic.com/a.woff2) }', 'css:3:19'],
    ];
    for (const [change, path] of cssChanges) {
      expect(check(VALID_HTML, `${VALID_CSS}\n${change}`), change).toContainEqual({
        code: 'outside_link_not_allowed',
        path,
      });
    }
    const styled = '<p style="background:url(https://x.example/a.png)">x</p>';
    expect(check(`${VALID_HTML}\n${styled}`, VALID_CSS)).toEqual([
      { code: 'outside_link_not_allowed', path: `html:5:${String(styled.indexOf('url(') + 1)}` },
    ]);
    expect(check('<style>p { background: url("x.png") }</style>')).toEqual([
      { code: 'outside_link_not_allowed', path: 'html:1:24' },
    ]);
    for (const name of [
      'action',
      'formaction',
      'poster',
      'background',
      'ping',
      'data',
      'xlink:href',
    ]) {
      expect(codes(check(`<p ${name}="x">y</p>`)), name).toEqual(['outside_link_not_allowed']);
    }

    expect(
      check('<a href="#declarations">x</a>', "p { font-family: 'Noto Sans Bengali'; }"),
    ).toEqual([]);
    expect(check('<p>x</p>', 'p { background: url(data:image/png;base64,AAAA); }')).toEqual([]);
    expect(check('<p>x</p>', "p { background: url( 'data:image/png;base64,AAAA'); }")).toEqual([]);
    // A tag in a comment is checked too.
    expect(codes(check('<!-- <link href="#x"> -->'))).toEqual(['outside_link_not_allowed']);
  });

  it('TC-R1-17-07 has the size limit in bytes', () => {
    expect(TEMPLATE_MAX_BYTES).toBe(262_144);
    expect(check('')).toEqual([{ code: 'template_empty', path: 'html:1:1' }]);
    expect(check('   \n\t ')).toEqual([{ code: 'template_empty', path: 'html:1:1' }]);
    const head = '<p>';
    const tail = '</p>';
    const exact = head + 'a'.repeat(TEMPLATE_MAX_BYTES - head.length - tail.length - 4) + tail;
    const css = 'p{}\n';
    expect(Buffer.byteLength(exact + css)).toBe(262_144);
    expect(check(exact, css)).toEqual([]);
    expect(check(exact + 'a', css)).toEqual([{ code: 'template_too_large', path: 'html:1:1' }]);
    // 1 Bengali character is 3 bytes: 2 ASCII bytes less plus 1 Bengali character is 1 byte more.
    const bengali = exact.slice(0, -tail.length - 2) + 'ক' + tail;
    expect(bengali.length).toBe(exact.length - 1);
    expect(Buffer.byteLength(bengali + css)).toBe(262_145);
    expect(check(bengali, css)).toEqual([{ code: 'template_too_large', path: 'html:1:1' }]);
    // No other check runs: a template that is too large and bad gives 1 problem.
    expect(check(`<script>${'a'.repeat(TEMPLATE_MAX_BYTES)}`)).toEqual([
      { code: 'template_too_large', path: 'html:1:1' },
    ]);
  });
});
