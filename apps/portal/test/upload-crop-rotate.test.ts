// @vitest-environment jsdom
// The crop dialog additions of R1-60 (revamp §8.5): rotate left and right by 90°, Reset, the guide
// (an oval for the photo, a base line for the signature), the preview at the print size, the
// applicant name, the caution text and a help text for each kind. jsdom has no canvas and no
// showModal: the test gives small fakes. rotatedSourceOf is a mock that gives an object of the
// rotated size, so the test sees which picture the dialog draws and gives to its host.
import { t } from '@prb/ui';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initialCrop,
  initialView,
  rotatedSize,
  type CropState,
  type PixelSize,
  type Rotation,
} from '../components/apply/upload/crop-math.js';

vi.mock('../components/apply/upload/rotate.js', async () => {
  const math = await import('../components/apply/upload/crop-math.js');
  return {
    rotatedSourceOf: vi.fn((source: { width: number; height: number }, rotation: Rotation) => {
      if (rotation === 0) return source;
      const size = math.rotatedSize({ widthPx: source.width, heightPx: source.height }, rotation);
      return { width: size.widthPx, height: size.heightPx, rotation };
    }),
  };
});

const rotate = await import('../components/apply/upload/rotate.js');
const { CropDialog } = await import('../components/apply/upload/CropDialog.js');
const rotatedSourceOf = vi.mocked(rotate.rotatedSourceOf);

const SOURCE = { width: 1000, height: 600 } as unknown as ImageBitmap;
const SIZE: PixelSize = { widthPx: 1000, heightPx: 600 };
const PHOTO: PixelSize = { widthPx: 138, heightPx: 177 };
const SIGNATURE: PixelSize = { widthPx: 350, heightPx: 90 };

interface FakeContext {
  canvas: HTMLCanvasElement;
  fillRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  ellipse: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
}

// 1 fake context for each canvas: the test reads its calls.
let contexts: Map<HTMLCanvasElement, FakeContext>;

function contextOf(canvas: Element | null): FakeContext {
  const found = canvas === null ? undefined : contexts.get(canvas as HTMLCanvasElement);
  if (found === undefined) throw new Error('no context');
  return found;
}

beforeEach(() => {
  contexts = new Map();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (context === undefined) {
      context = {
        canvas: this,
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        ellipse: vi.fn(),
        arc: vi.fn(),
        stroke: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
      };
      contexts.set(this, context);
    }
    return context;
  } as unknown as HTMLCanvasElement['getContext'];
  HTMLElement.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function dialogWith(
  options: {
    kind?: 'photo' | 'signature';
    lang?: 'en' | 'bn';
    applicantName?: string;
    caution?: string;
  } = {},
) {
  const kind = options.kind ?? 'photo';
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const view = render(
    createElement(CropDialog, {
      lang: options.lang ?? 'en',
      kind,
      source: SOURCE,
      target: kind === 'photo' ? PHOTO : SIGNATURE,
      applicantName: options.applicantName,
      caution: options.caution,
      onConfirm,
      onCancel,
    }),
  );
  const dialog = view.container.querySelector('dialog');
  const canvas = view.container.querySelector<HTMLCanvasElement>('.rb-crop-stage canvas');
  const print = view.container.querySelector<HTMLCanvasElement>('canvas.rb-crop-print');
  if (dialog === null || canvas === null || print === null) throw new Error('no dialog');
  return { view, dialog, canvas, print, onConfirm, onCancel };
}

function confirmed(onConfirm: ReturnType<typeof vi.fn>): {
  crop: CropState;
  picture: { width: number; height: number };
} {
  const call = onConfirm.mock.calls[0] as [CropState, { width: number; height: number }];
  return { crop: call[0], picture: call[1] };
}

describe('the crop dialog of R1-60', () => {
  it('TC-R1-60-31 (dialog) the keys [ ] and 0, and the R1-15 keys', () => {
    // ] then Enter: the picture is the source turned to the right (600 x 1000).
    const right = dialogWith();
    fireEvent.keyDown(right.dialog, { key: ']' });
    expect(rotatedSourceOf).toHaveBeenLastCalledWith(SOURCE, 90);
    fireEvent.keyDown(right.canvas, { key: 'Enter' });
    expect(right.onConfirm).toHaveBeenCalledTimes(1);
    const turned = confirmed(right.onConfirm);
    expect([turned.picture.width, turned.picture.height]).toEqual([600, 1000]);
    expect(turned.crop).toEqual(initialCrop(rotatedSize(SIZE, 90), PHOTO));
    cleanup();

    // [ from the start: the rotation is 270.
    const left = dialogWith();
    fireEvent.keyDown(left.dialog, { key: '[' });
    expect(rotatedSourceOf).toHaveBeenLastCalledWith(SOURCE, 270);
    // The keys text and the description of the crop control.
    const keys = document.getElementById(left.canvas.getAttribute('aria-describedby') ?? '');
    expect(keys?.tagName).toBe('P');
    expect(keys?.textContent).toBe(t('en', 'upload.crop.keysAll'));
    cleanup();

    // The R1-15 keys act as on main (source 1000 x 600, no rotation).
    const keysR115 = dialogWith();
    for (const key of ['+', '+', '-', '=', '_']) {
      fireEvent.keyDown(keysR115.dialog, { key });
    }
    fireEvent.keyDown(keysR115.dialog, { key: 'ArrowLeft' });
    fireEvent.keyDown(keysR115.dialog, { key: 'ArrowUp', shiftKey: true });
    fireEvent.keyDown(keysR115.canvas, { key: 'Enter' });
    const moved = confirmed(keysR115.onConfirm);
    expect(moved.crop.zoom).toBeCloseTo(1.25, 9);
    expect(moved.picture).toBe(SOURCE);
    // The area of zoom 1.25 is 600 x 769.6 → 374.1 x 480 px in the middle; left by 1 %, up by 10 %.
    const w = (600 * 138) / 177 / 1.25;
    const h = 600 / 1.25;
    expect(moved.crop.x).toBeCloseTo((1000 - w) / 2 + 10, 6);
    expect(moved.crop.y).toBeCloseTo((600 - h) / 2 + 60, 6);
    cleanup();

    // 0 after a rotate and a zoom: the start view.
    const reset = dialogWith();
    fireEvent.keyDown(reset.dialog, { key: ']' });
    fireEvent.keyDown(reset.dialog, { key: '+' });
    fireEvent.keyDown(reset.dialog, { key: 'ArrowRight' });
    fireEvent.keyDown(reset.dialog, { key: '0' });
    fireEvent.keyDown(reset.canvas, { key: 'Enter' });
    const start = initialView(SIZE, PHOTO);
    expect(confirmed(reset.onConfirm).crop).toEqual(start.crop);
    expect(confirmed(reset.onConfirm).picture).toBe(SOURCE);
    cleanup();

    // The 3 buttons have a visible text and do the same as their keys.
    const buttons = dialogWith();
    const rotateLeft = buttons.view.getByRole('button', { name: 'Rotate left' });
    const rotateRight = buttons.view.getByRole('button', { name: 'Rotate right' });
    const resetButton = buttons.view.getByRole('button', { name: 'Reset' });
    expect(rotateLeft.textContent).toBe('Rotate left');
    expect(rotateRight.textContent).toBe('Rotate right');
    expect(resetButton.textContent).toBe('Reset');
    for (const button of [rotateLeft, rotateRight, resetButton]) {
      expect(button.className).toBe('rb-btn rb-btn-secondary');
    }
    // The 3 buttons come before "Zoom out".
    const foot = Array.from(buttons.view.container.querySelectorAll('.rb-crop-foot button')).map(
      (button) => button.textContent,
    );
    expect(foot.slice(0, 4)).toEqual(['Rotate left', 'Rotate right', 'Reset', 'Zoom out']);
    fireEvent.click(rotateLeft);
    expect(rotatedSourceOf).toHaveBeenLastCalledWith(SOURCE, 270);
    fireEvent.click(rotateRight);
    fireEvent.click(rotateRight);
    expect(rotatedSourceOf).toHaveBeenLastCalledWith(SOURCE, 90);
    fireEvent.click(buttons.view.getByRole('button', { name: 'Zoom in' }));
    resetButton.focus();
    fireEvent.click(resetButton);
    expect(document.activeElement).toBe(resetButton);
    fireEvent.keyDown(buttons.canvas, { key: 'Enter' });
    expect(confirmed(buttons.onConfirm).crop).toEqual(start.crop);
    expect(confirmed(buttons.onConfirm).picture).toBe(SOURCE);
    // No live region announces a key press.
    expect(buttons.view.container.querySelector('[aria-live], [role="status"]')).toBeNull();
  });

  it('TC-R1-60-32 (dialog) the guide of each kind', () => {
    const photo = dialogWith();
    const guides = photo.view.container.querySelectorAll('svg.rb-crop-guide');
    expect(guides).toHaveLength(1);
    const guide = guides[0];
    if (guide === undefined) throw new Error('no guide');
    expect(guide.getAttribute('aria-hidden')).toBe('true');
    expect(guide.getAttribute('viewBox')).toBe('0 0 100 100');
    expect(guide.getAttribute('preserveAspectRatio')).toBe('none');
    const ellipses = guide.querySelectorAll('ellipse');
    expect(ellipses).toHaveLength(1);
    expect(ellipses[0]?.getAttribute('cx')).toBe('50');
    expect(ellipses[0]?.getAttribute('cy')).toBe('45');
    expect(ellipses[0]?.getAttribute('rx')).toBe('32');
    expect(ellipses[0]?.getAttribute('ry')).toBe('38');
    expect(guide.querySelector('line')).toBeNull();
    expect(guide.closest('canvas')).toBeNull();
    expect(guide.parentElement?.classList.contains('rb-crop-stage')).toBe(true);
    // drawCrop is the only draw on the 2 canvases.
    for (const canvas of [photo.canvas, photo.print]) {
      const context = contextOf(canvas);
      expect(context.drawImage).toHaveBeenCalled();
      expect(context.ellipse).not.toHaveBeenCalled();
      expect(context.arc).not.toHaveBeenCalled();
      expect(context.stroke).not.toHaveBeenCalled();
    }
    cleanup();

    const signature = dialogWith({ kind: 'signature' });
    const lines = signature.view.container.querySelectorAll('svg.rb-crop-guide line');
    expect(lines).toHaveLength(1);
    expect(signature.view.container.querySelector('svg.rb-crop-guide ellipse')).toBeNull();
    expect(lines[0]?.getAttribute('x1')).toBe('4');
    expect(lines[0]?.getAttribute('x2')).toBe('96');
    expect(lines[0]?.getAttribute('y1')).toBe('75');
    expect(lines[0]?.getAttribute('y2')).toBe('75');
    expect(
      signature.view.container.querySelector('svg.rb-crop-guide')?.getAttribute('aria-hidden'),
    ).toBe('true');
  });

  it('TC-R1-60-33 (dialog) the print preview', () => {
    const photo = dialogWith();
    expect(photo.print.classList.contains('rb-crop-print-photo')).toBe(true);
    expect(photo.print.getAttribute('role')).toBe('img');
    expect(photo.view.getByRole('img', { name: 'Print size preview' })).toBe(photo.print);
    expect([photo.print.getAttribute('width'), photo.print.getAttribute('height')]).toEqual([
      '276',
      '354',
    ]);
    const figure = photo.print.closest('figure');
    expect(figure?.classList.contains('rb-crop-printbox')).toBe(true);
    expect(figure?.querySelector('figcaption')?.textContent).toBe('Print size preview');
    // Read once (lead review): the name comes from the caption only.
    expect(photo.print.hasAttribute('aria-label')).toBe(false);
    const caption = figure?.querySelector('figcaption');
    expect(caption?.id).not.toBe('');
    expect(photo.print.getAttribute('aria-labelledby')).toBe(caption?.id);
    expect(figure?.querySelector('p.rb-crop-print-note')?.textContent).toBe(
      'Shown smaller than the print size',
    );
    const preview = contextOf(photo.print);
    const before = preview.drawImage.mock.calls.length;
    fireEvent.keyDown(photo.dialog, { key: 'ArrowLeft' });
    expect(preview.drawImage.mock.calls.length).toBe(before + 1);
    const start = initialCrop(SIZE, PHOTO);
    const last = preview.drawImage.mock.calls.at(-1) as unknown[];
    expect(last[1]).toBeCloseTo(start.x + 10, 6);
    // The stage canvas shows the same crop.
    expect((contextOf(photo.canvas).drawImage.mock.calls.at(-1) as unknown[])[1]).toBeCloseTo(
      start.x + 10,
      6,
    );
    cleanup();

    const signature = dialogWith({ kind: 'signature' });
    expect(signature.print.classList.contains('rb-crop-print-sign')).toBe(true);
    expect(signature.print.classList.contains('rb-crop-print-photo')).toBe(false);
    expect([signature.print.getAttribute('width'), signature.print.getAttribute('height')]).toEqual(
      ['700', '180'],
    );
  });

  it('TC-R1-60-34 (dialog) the name, the caution and a help text for each kind', () => {
    const caution = 'Check that your photo fits well inside the white box.';
    const photo = dialogWith({ applicantName: 'ANANYA MONDAL', caution });
    const text = photo.dialog.textContent;
    expect(text).toContain('Applicant name: ANANYA MONDAL');
    expect(photo.view.container.querySelector('p.rb-crop-name')?.textContent).toBe(
      'Applicant name: ANANYA MONDAL',
    );
    const cautionText = photo.view.container.querySelector('p.rb-crop-caution');
    expect(cautionText?.querySelector('strong')?.textContent).toBe('Caution:');
    expect(cautionText?.textContent).toContain(caution);
    const help = document.getElementById(photo.dialog.getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toBe(t('en', 'upload.crop.helpPhoto'));
    expect(text).not.toContain('face or signature');
    // The order of the body parts.
    const body = photo.view.container.querySelector('.rb-modal-body');
    const order = Array.from(body?.children ?? []).map(
      (child) => `${child.tagName.toLowerCase()}.${child.className}`,
    );
    expect(order).toEqual([
      'p.',
      'p.',
      'p.rb-crop-name',
      'div.rb-crop-stage',
      'figure.rb-crop-printbox',
      'p.rb-crop-caution',
    ]);
    cleanup();

    const signature = dialogWith({ kind: 'signature', applicantName: 'ANANYA MONDAL', caution });
    const signHelp = document.getElementById(
      signature.dialog.getAttribute('aria-describedby') ?? '',
    );
    expect(signHelp?.textContent).toBe(t('en', 'upload.crop.helpSignature'));
    expect(signature.dialog.textContent).not.toContain('face or signature');
    expect(signature.dialog.textContent).toContain('Applicant name: ANANYA MONDAL');
    cleanup();

    // bn: the bn texts; the name stays Latin.
    const bn = dialogWith({ lang: 'bn', applicantName: 'ANANYA MONDAL', caution: 'বাক্স' });
    expect(bn.view.container.querySelector('p.rb-crop-name')?.textContent).toBe(
      t('bn', 'upload.applicantName', { name: 'ANANYA MONDAL' }),
    );
    expect(bn.view.container.querySelector('p.rb-crop-name')?.textContent).toContain(
      'ANANYA MONDAL',
    );
    const bnHelp = document.getElementById(bn.dialog.getAttribute('aria-describedby') ?? '');
    expect(bnHelp?.textContent).toBe(t('bn', 'upload.crop.helpPhoto'));
    expect(bn.dialog.textContent).toContain(t('bn', 'upload.crop.keysAll'));
    expect(bn.dialog.textContent).toContain(t('bn', 'upload.crop.printPreview'));
    expect(bn.view.container.querySelector('p.rb-crop-caution strong')?.textContent).toBe(
      t('bn', 'upload.caution.lead'),
    );
    for (const key of [
      'upload.crop.rotateLeft',
      'upload.crop.rotateRight',
      'upload.crop.reset',
    ] as const) {
      expect(bn.view.getByRole('button', { name: t('bn', key) })).toBeTruthy();
    }
    cleanup();

    // No applicantName and no caution: no name and no caution part.
    const none = dialogWith();
    expect(none.view.container.querySelector('.rb-crop-name')).toBeNull();
    expect(none.view.container.querySelector('.rb-crop-caution')).toBeNull();
  });

  it('TC-R1-60-68 (crop) the dialog renders and acts with no console call', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    for (const lang of ['en', 'bn'] as const) {
      for (const kind of ['photo', 'signature'] as const) {
        const shown = dialogWith({ lang, kind, applicantName: 'ANANYA MONDAL', caution: 'x' });
        for (const key of [']', '[', '[', '+', 'ArrowLeft', '0', '-']) {
          fireEvent.keyDown(shown.dialog, { key });
        }
        const buttons = Array.from(shown.view.container.querySelectorAll('.rb-crop-foot button'));
        // The rotate, reset and zoom buttons (not cancel or confirm).
        for (const button of buttons.slice(0, 5)) fireEvent.click(button);
        fireEvent.keyDown(shown.canvas, { key: 'Enter' });
        expect(shown.onConfirm).toHaveBeenCalledTimes(1);
        cleanup();
      }
    }
    const cancel = dialogWith();
    fireEvent(cancel.dialog, new Event('cancel', { cancelable: true }));
    expect(cancel.onCancel).toHaveBeenCalledTimes(1);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
