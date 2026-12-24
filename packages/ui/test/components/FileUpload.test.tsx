// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { FileUpload } from '../../src/form/index.js';
import { all, one, renderDom, text } from '../support/form-dom.js';

afterEach(cleanup);

const BASE = {
  kind: 'document',
  title: 'OBC-A certificate',
  accept: '.pdf',
  required: true,
} as const;
const FILE = { name: 'obc-a-certificate.pdf', size: 421888 };
const ERROR = 'This file is 612 KB. Upload a PDF of 500 KB or less.';

describe('FileUpload', () => {
  it('TC-R1-38-52 (unit) the source has the client directive', () => {
    // The input has its own change handler, so a server component that renders FileUpload gives
    // 500 without the directive (found by TC-R1-38-74 in the gallery).
    const path = join(import.meta.dirname, '../../src/form/FileUpload.tsx');
    expect(readFileSync(path, 'utf8')).toMatch(/^'use client';/);
  });

  it('TC-R1-38-52 (empty) a file input with the visible label Choose file', () => {
    const { root } = renderDom(<FileUpload {...BASE} state="empty" />);
    const zone = one(root, '.rb-upload');
    expect(zone.dataset['state']).toBe('empty');
    const input = one(root, 'input[type="file"]');
    expect(input.getAttribute('accept')).toBe('.pdf');
    expect(input.className).toBe('rb-sr');
    expect(input.hasAttribute('required')).toBe(true);
    const label = input.closest('label');
    expect(label?.className).toBe('rb-btn rb-btn-secondary rb-btn-sm');
    expect(text(label)).toBe('Choose file');
    expect(label?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(text(one(root, '.rb-upload-title'))).toBe('OBC-A certificate*');
    expect(all(root, 'progress')).toHaveLength(0);
  });

  it('TC-R1-38-52 (empty) the label follows the kind', () => {
    const photo = renderDom(
      <FileUpload kind="photo" title="Photograph" accept="image/jpeg" state="empty" />,
    ).root;
    expect(text(one(photo, 'label.rb-btn'))).toBe('Choose photo');
    expect(all(photo, '.rb-upload-thumb-sign')).toHaveLength(0);
    const sign = renderDom(
      <FileUpload kind="signature" title="Signature" accept="image/jpeg" state="error" />,
    ).root;
    expect(text(one(sign, 'label.rb-btn'))).toBe('Choose signature');
    expect(all(sign, '.rb-upload-thumb-sign')).toHaveLength(1);
  });

  it('TC-R1-38-52 (dragover) the zone has the drag-over state and keeps the input', () => {
    const { root } = renderDom(<FileUpload {...BASE} state="dragover" />);
    expect(one(root, '.rb-upload').dataset['state']).toBe('dragover');
    expect(all(root, 'input[type="file"]')).toHaveLength(1);
  });

  it('TC-R1-38-52 (uploading) a native progress element and no inline style', () => {
    const { html, root } = renderDom(
      <FileUpload {...BASE} state="uploading" progress={64} file={FILE} />,
    );
    expect(one(root, '.rb-upload').dataset['state']).toBe('uploading');
    const progress = one(root, 'progress');
    expect(progress.className).toBe('rb-upload-progress');
    expect(progress.getAttribute('max')).toBe('100');
    expect(progress.getAttribute('value')).toBe('64');
    expect(progress.getAttribute('aria-label')).toBe('Uploading OBC-A certificate');
    expect(text(one(root, '.rb-upload-file'))).toBe('obc-a-certificate.pdf, 412 KB. Uploading 64%');
    expect(all(root, '.rb-progress')).toHaveLength(0);
    expect(all(root, '.rb-progress > span')).toHaveLength(0);
    expect(all(root, '[style]')).toHaveLength(0);
    expect(html).not.toContain('style=');
    expect(all(root, 'input[type="file"]')).toHaveLength(0);
  });

  it('TC-R1-38-52 (done) the file name and size, Replace and Remove, no Crop', () => {
    const { html, root } = renderDom(<FileUpload {...BASE} state="done" file={FILE} />);
    expect(one(root, '.rb-upload').dataset['state']).toBe('done');
    expect(text(one(root, '.rb-upload-file'))).toBe('obc-a-certificate.pdf, 412 KB');
    const replace = one(root, 'input[type="file"]').closest('label');
    expect(replace?.className).toBe('rb-btn rb-btn-secondary rb-btn-sm');
    expect(text(replace)).toBe('Replace');
    // A file is there: the replace input is not required.
    expect(one(root, 'input[type="file"]').hasAttribute('required')).toBe(false);
    const remove = one(root, 'button');
    expect(remove.getAttribute('type')).toBe('button');
    expect(remove.className).toBe('rb-btn rb-btn-tertiary rb-btn-sm');
    expect(text(remove)).toBe('Remove');
    expect(html).not.toMatch(/crop/i);
  });

  it('TC-R1-38-52 (error) the message is under the title, with the error state', () => {
    const { root } = renderDom(<FileUpload {...BASE} state="error" error={ERROR} />);
    expect(one(root, '.rb-upload').dataset['state']).toBe('error');
    const title = one(root, '.rb-upload-title');
    const error = title.nextElementSibling;
    expect(error?.className).toBe('rb-error-msg');
    expect(text(error)).toBe(ERROR);
    expect(error?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    const input = one(root, 'input[type="file"]');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error?.id);
  });

  it('TC-R1-38-52 (boundaries) progress 0 and 100 are accepted; 101 and -1 throw', () => {
    for (const progress of [0, 100]) {
      const { root } = renderDom(
        <FileUpload {...BASE} state="uploading" progress={progress} file={FILE} />,
      );
      expect(one(root, 'progress').getAttribute('value')).toBe(String(progress));
      expect(text(one(root, '.rb-upload-file'))).toBe(
        `obc-a-certificate.pdf, 412 KB. Uploading ${progress}%`,
      );
    }
    for (const progress of [101, -1, Number.NaN]) {
      expect(() =>
        renderDom(<FileUpload {...BASE} state="uploading" progress={progress} file={FILE} />),
      ).toThrow(new RangeError('progress must be 0 to 100'));
    }
  });

  it('TC-R1-38-52 (spec, bn) the rules list and the Bengali texts', () => {
    const { root } = renderDom(
      <FileUpload
        {...BASE}
        lang="bn"
        spec={['PDF, up to 500 KB']}
        state="uploading"
        progress={64}
        file={FILE}
      />,
    );
    expect(all(root, '.rb-upload-spec li').map((li) => text(li))).toEqual(['PDF, up to 500 KB']);
    expect(text(one(root, '.rb-upload-file'))).toBe(
      'obc-a-certificate.pdf, আকার ৪১২ KB। আপলোড হচ্ছে ৬৪%',
    );
    expect(one(root, 'progress').getAttribute('aria-label')).toBe('OBC-A certificate আপলোড হচ্ছে');
  });

  it('TC-R1-38-52 (events) a chosen file goes to onChoose; Remove calls onRemove', () => {
    const onChoose = vi.fn();
    const onRemove = vi.fn();
    const { rerender } = render(
      <FileUpload {...BASE} state="empty" onChoose={onChoose} onRemove={onRemove} />,
    );
    const file = new File(['%PDF'], 'obc-a-certificate.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [file] } });
    expect(onChoose).toHaveBeenCalledWith(file);
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [] } });
    expect(onChoose).toHaveBeenCalledTimes(1);
    rerender(
      <FileUpload {...BASE} state="done" file={FILE} onChoose={onChoose} onRemove={onRemove} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-38-52 (fixture) file-upload shows 5 states, or the state of ?state=', () => {
    const fixture = formFixtures['file-upload'];
    if (fixture === undefined) throw new Error('no fixture file-upload');
    for (const lang of ['en', 'bn'] as const) {
      const every = renderDom(fixture.render({ lang, params: {} }));
      expect(every.html).not.toContain(' style="');
      expect(all(every.root, '.rb-upload').map((z) => z.dataset['state'])).toEqual([
        'empty',
        'dragover',
        'uploading',
        'done',
        'error',
      ]);
      const uploading = renderDom(fixture.render({ lang, params: { state: 'uploading' } }));
      expect(all(uploading.root, '.rb-upload')).toHaveLength(1);
      expect(all(uploading.root, 'progress')).toHaveLength(1);
      expect(all(uploading.root, '[style]')).toHaveLength(0);
    }
  });

  it('TC-R1-15-68 (component) FileUpload shows no Remove when removable is false', () => {
    const shown = renderDom(<FileUpload {...BASE} state="done" file={FILE} />);
    expect(text(shown.root)).toContain('Remove');
    cleanup();
    const hidden = renderDom(<FileUpload {...BASE} state="done" file={FILE} removable={false} />);
    expect(text(hidden.root)).not.toContain('Remove');
    expect(text(hidden.root)).toContain('Replace');
  });

  it('TC-R1-15-63 (component) FileUpload shows Try again in the error state with onRetry', () => {
    const none = renderDom(<FileUpload {...BASE} state="error" error={ERROR} />);
    expect(text(none.root)).not.toContain('Try again');
    cleanup();
    const onRetry = vi.fn();
    render(<FileUpload {...BASE} state="error" error={ERROR} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again: OBC-A certificate' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-15-63 (component) gate N3: each Try again button has the title in its name', () => {
    render(
      <>
        <FileUpload {...BASE} state="error" error={ERROR} onRetry={vi.fn()} />
        <FileUpload {...BASE} title="Photograph" state="error" error={ERROR} onRetry={vi.fn()} />
        <FileUpload
          {...BASE}
          title="স্বাক্ষর"
          lang="bn"
          state="error"
          error={ERROR}
          onRetry={vi.fn()}
        />
      </>,
    );
    const names = screen
      .getAllByRole('button')
      .map((button) => [button.textContent, button.getAttribute('aria-label')]);
    expect(names).toEqual([
      ['Try again', 'Try again: OBC-A certificate'],
      ['Try again', 'Try again: Photograph'],
      ['আবার চেষ্টা করুন', 'আবার চেষ্টা করুন: স্বাক্ষর'],
    ]);
  });

  it('TC-R1-15-67 (component) gate D5: the rules of the slot are in the description of the chooser', () => {
    const { root } = renderDom(
      <FileUpload {...BASE} spec={['PDF file', '100 KB to 300 KB']} state="error" error={ERROR} />,
    );
    const input = one(root, 'input[type="file"]');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    const spec = one(root, '.rb-upload-spec');
    expect(spec.id).not.toBe('');
    expect(ids).toEqual([one(root, '.rb-upload-title').id, spec.id, one(root, '.rb-error-msg').id]);
    cleanup();
    // No rules: no id of a list.
    const plain = renderDom(<FileUpload {...BASE} state="empty" />).root;
    expect(one(plain, 'input[type="file"]').getAttribute('aria-describedby')?.split(' ')).toEqual([
      one(plain, '.rb-upload-title').id,
    ]);
  });

  it('TC-R1-15-60 (component) FileUpload shows the preview in place of the icon', () => {
    const { root } = renderDom(
      <FileUpload {...BASE} state="done" file={FILE} preview={<img alt="Preview" src="x.png" />} />,
    );
    const thumb = one(root, '.rb-upload-thumb');
    expect(thumb.querySelector('img')).not.toBeNull();
    expect(thumb.querySelector('svg')).toBeNull();
  });

  it('TC-R1-60-09 (FileUpload) replaceLabel, headless and describedBy', () => {
    // With none of the 3 props the markup does not change (the snapshot is from before R1-60).
    const SPEC = ['PDF file', '100 KB to 300 KB'];
    expect(
      renderDom(<FileUpload {...BASE} spec={SPEC} state="empty" />).html,
    ).toMatchInlineSnapshot(
      `"<div class="rb-upload" data-state="empty"><div class="rb-upload-thumb" aria-hidden="true"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path></svg></div><div class="rb-upload-body"><p class="rb-upload-title" id="_R_0_-title">OBC-A certificate<span class="rb-req" aria-hidden="true">*</span></p><ul class="rb-upload-spec" id="_R_0_-spec"><li>PDF file</li><li>100 KB to 300 KB</li></ul><div class="rb-actions"><label class="rb-btn rb-btn-secondary rb-btn-sm"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" x2="12" y1="3" y2="15"></line></svg>Choose file<input type="file" accept=".pdf" class="rb-sr" required="" aria-describedby="_R_0_-title _R_0_-spec"/></label></div></div></div>"`,
    );
    expect(
      renderDom(<FileUpload {...BASE} spec={SPEC} state="done" file={FILE} />).html,
    ).toMatchInlineSnapshot(
      `"<div class="rb-upload" data-state="done"><div class="rb-upload-thumb" aria-hidden="true"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path></svg></div><div class="rb-upload-body"><p class="rb-upload-title" id="_R_0_-title">OBC-A certificate<span class="rb-req" aria-hidden="true">*</span></p><p class="rb-upload-file"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg><span>obc-a-certificate.pdf, 412 KB</span></p><ul class="rb-upload-spec" id="_R_0_-spec"><li>PDF file</li><li>100 KB to 300 KB</li></ul><div class="rb-actions"><label class="rb-btn rb-btn-secondary rb-btn-sm"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" x2="12" y1="3" y2="15"></line></svg>Replace<input type="file" accept=".pdf" class="rb-sr" aria-describedby="_R_0_-title _R_0_-spec"/></label><button type="button" class="rb-btn rb-btn-tertiary rb-btn-sm">Remove</button></div></div></div>"`,
    );

    // replaceLabel: the text of the chooser in the state done.
    const replaced = renderDom(
      <FileUpload
        kind="photo"
        title="Photograph"
        accept="image/jpeg"
        state="done"
        file={FILE}
        replaceLabel="Replace photo"
      />,
    ).root;
    expect(text(one(replaced, 'input[type="file"]').closest('label'))).toBe('Replace photo');
    const plain = renderDom(
      <FileUpload kind="photo" title="Photograph" accept="image/jpeg" state="done" file={FILE} />,
    ).root;
    expect(text(one(plain, 'input[type="file"]').closest('label'))).toBe('Replace');
    // replaceLabel has no effect in the state empty.
    const empty = renderDom(
      <FileUpload
        kind="photo"
        title="Photograph"
        accept="image/jpeg"
        state="empty"
        replaceLabel="Replace photo"
      />,
    ).root;
    expect(text(one(empty, 'input[type="file"]').closest('label'))).toBe('Choose photo');

    // headless: the host shows the title and the rules.
    for (const state of ['empty', 'done', 'error'] as const) {
      const headless = renderDom(
        <FileUpload {...BASE} spec={SPEC} state={state} file={FILE} error={ERROR} headless />,
      ).root;
      const title = one(headless, '.rb-upload-title');
      expect(title.classList.contains('rb-sr'), state).toBe(true);
      expect(text(title), state).toBe('OBC-A certificate');
      expect(all(headless, '.rb-req'), state).toHaveLength(0);
      expect(all(headless, '.rb-upload-spec'), state).toHaveLength(0);
      // The chooser keeps the title in its description.
      const ids = one(headless, 'input[type="file"]').getAttribute('aria-describedby')?.split(' ');
      expect(ids?.[0], state).toBe(title.id);
    }

    // describedBy: more ids at the end of the description of the chooser.
    for (const state of ['empty', 'done', 'error'] as const) {
      const described = renderDom(
        <FileUpload {...BASE} state={state} file={FILE} error={ERROR} describedBy="a b" />,
      ).root;
      const value = one(described, 'input[type="file"]').getAttribute('aria-describedby') ?? '';
      expect(value.endsWith(' a b'), `${state}: ${value}`).toBe(true);
      expect(value.split(' ')[0], state).toBe(one(described, '.rb-upload-title').id);
    }
  });
});

describe('FileUpload (R1-97)', () => {
  it('TC-R1-97-77 (error) a number and its unit stay together in the error of a picture card', () => {
    const { root } = renderDom(
      <FileUpload
        {...BASE}
        headless
        state="error"
        error="The photo must be 10 KB to 50 KB. Your file is 99.9 KB."
      />,
    );
    const message = one(root, '.rb-error-msg');
    // The message is a flex row: the text is 1 item beside the icon.
    expect(message.children).toHaveLength(2);
    expect(text(message)).toBe('The photo must be 10 KB to 50 KB. Your file is 99.9 KB.');
    expect(all(message, '.rb-keep').map((node) => node.textContent)).toEqual([
      '10 KB',
      '50 KB.',
      '99.9 KB.',
    ]);
  });
});
