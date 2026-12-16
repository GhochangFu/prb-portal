# @prb/documents

Document templates and the application PDF (R1-17). This README is written in ASD-STE100
Simplified Technical English.

## Template format (lead decision L3)

A template has a `kind` (`application_pdf`), an HTML text and a CSS text for each language (`en`,
`bn`). The HTML can hold 4 forms of placeholder:

| Form                           | Output                                                                   |
| ------------------------------ | ------------------------------------------------------------------------ |
| `{{name}}`, `{{group.key}}`    | The text value, always HTML-escaped (`&` `<` `>` `"` `'`).               |
| `{{image name}}`               | `<img src="data:image/jpeg;base64,..." alt="">` of an image field.       |
| `{{#each list}} ... {{/each}}` | The inner text 1 time for each item of a list, in the order of the data. |
| `{{this.name}}` (in a block)   | A field of the item (also `{{name}}` in a block).                        |

A block can hold 1 block of a list field of its item (`sections` holds `rows`). A deeper block, or
a block of a list that is open now, is not valid. White space in a placeholder is allowed
(`{{ name }}`).

A placeholder in a tag must be a text value in a quoted attribute value (`title="{{name}}"`). It
cannot be in an unquoted value, in a `style` value, in an `on...` value, in a URL attribute, in a
`<style>` text or in the CSS text.

## Field list of `application_pdf`

| Field                                                      | Type  | Required |
| ---------------------------------------------------------- | ----- | -------- |
| `application_no`, `drive_name`, `advertisement_no`, `name` | text  | yes      |
| `father_name`, `mother_name`                               | text  | no       |
| `submitted_on`, `place`                                    | text  | yes      |
| `photo`, `signature`                                       | image | yes      |
| `sections` (`title`, `rows` (`label`, `value`))            | list  | yes      |
| `declarations` (`text`)                                    | list  | yes      |
| `label` (11 keys: the texts of the labels)                 | group | yes      |

The list has no identity number, no password and no secret.

## Refused items (`checkTemplate`)

- `template_empty`: the HTML is empty or only white space.
- `template_too_large`: the HTML plus the CSS is more than 262,144 UTF-8 bytes.
- `script_not_allowed`: the tags `script`, `iframe`, `frame`, `frameset`, `object`, `embed`,
  `applet`, `form`, `base`; `meta` with `http-equiv`; an attribute `on...`; a `javascript:` value
  (also with character references or white space); in CSS `expression(`, `behavior:`,
  `-moz-binding` and `</style`.
- `outside_link_not_allowed`: the tag `link`; the attributes `src`, `srcset`, `action`,
  `formaction`, `poster`, `background`, `ping`, `data`, `xlink:href`, `lowsrc`, `dynsrc`; an
  `href` that does not start with `#`; in CSS `@import`, a `url(` that is not a `data:` URL, and an
  `image-set(` with a text that is not a `data:` URL.
- `bad_placeholder`, `raw_output_not_allowed` (`{{{...}}}`), `unknown_field`, `not_a_list`,
  `not_an_image`, `block_not_closed`, `block_not_open`, `nested_block_not_allowed`.

Each problem has the path `html:<line>:<column>` or `css:<line>:<column>` of its start.

## Errors of `renderTemplate`

`TemplateError` with a `code` and a `field` (a field name, never a value): `invalid_template` (the
template has a problem), `missing_value` (a required field that the template uses), `unknown_field`
(a data key that is not in the field list), `bad_value` (a value of the wrong type), `bad_image`
(an image that is not a JPEG). The renderer never logs.

## Example

```ts
import { renderTemplate } from '@prb/documents';

renderTemplate(
  { kind: 'application_pdf', html: '<p>{{application_no}}</p><p>{{name}}</p>', css: '' },
  { application_no: 'WC24000001', name: 'A & B' },
);
// '<p>WC24000001</p><p>A &amp; B</p>'
```

## Library

`LIBRARY` is a frozen list in code: `application_pdf_standard` version `1`. A drive file names a
code (`templates.applicationPdf`); the default is `application_pdf_standard`. `findTemplate` gives
the highest version of a code. A template changes only through a pull request (design conflict
DC1); R1-30 adds the editor.
