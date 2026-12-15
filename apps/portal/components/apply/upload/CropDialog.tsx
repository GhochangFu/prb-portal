'use client';
// The crop dialog of the photo and the signature (R1-15, design §12.1, Accessibility.md). A native
// dialog opened with showModal(): the browser keeps the focus in it, and Escape closes it. The
// pointer moves the picture; the arrow keys move it by 1 % of the source (10 % with Shift); + and
// - zoom; Enter and the confirm button use the crop area. The canvas is the keyboard crop control
// (role application): its name is upload.crop.area, and the visible text upload.crop.keysAll tells
// the keys. No inline style: the canvas size is in its attributes, the display size in CSS classes.
// R1-60 (revamp §8.5, L8): [ and ] and 2 buttons turn the picture by 90°; 0 and Reset give the
// start view. A turn is a turned source (rotatedSourceOf), so the R1-15 crop math stays. An SVG
// guide over the canvas (an oval for the photo, a base line for the signature), a second canvas
// with the crop at the print size, the applicant name and the caution text of the card.
import { t, type Lang } from '@prb/ui';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import {
  cropArea,
  initialView,
  moveCrop,
  rotateView,
  type CropState,
  type CropView,
  type PixelSize,
} from './crop-math';
import { rotatedSourceOf } from './rotate';

/** The zoom of 1 press of + or -. */
const ZOOM_STEP = 1.25;
/** The canvas of the dialog has 2 canvas pixels for each target pixel (a sharp view). */
const VIEW_SCALE = 2;

/** A picture of the browser with its size (an ImageBitmap). */
export interface CropSource {
  width: number;
  height: number;
}

/** Draws the crop area of the source on the whole canvas, on white (a JPEG has no alpha). */
export function drawCrop(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource & CropSource,
  crop: CropState,
  target: PixelSize,
): void {
  const { width, height } = context.canvas;
  const area = cropArea(crop, { widthPx: source.width, heightPx: source.height }, target);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, crop.x, crop.y, area.w, area.h, 0, 0, width, height);
}

export interface CropDialogProps {
  lang: Lang;
  kind: 'photo' | 'signature';
  source: CanvasImageSource & CropSource;
  target: PixelSize;
  /** With it: "Applicant name: <NAME>" shows. */
  applicantName?: string | undefined;
  /** The caution text of the card. */
  caution?: string | undefined;
  /** `picture` is the rotated source: the host draws the JPEG from it with drawCrop. */
  onConfirm: (crop: CropState, picture: CanvasImageSource & CropSource) => void;
  onCancel: () => void;
}

/** The guide over the crop canvas: decoration only, the help text tells it. */
function CropGuide(props: { kind: 'photo' | 'signature' }): ReactElement {
  return (
    <svg
      className="rb-crop-guide"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      {props.kind === 'signature' ? (
        <line x1="4" x2="96" y1="75" y2="75" />
      ) : (
        <ellipse cx="50" cy="45" rx="32" ry="38" />
      )}
    </svg>
  );
}

export function CropDialog(props: CropDialogProps): ReactElement {
  const { lang, kind, source, target, applicantName, caution, onConfirm, onCancel } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const printRef = useRef<HTMLCanvasElement>(null);
  // 1 answer only: a second press of the confirm button does nothing.
  const answered = useRef(false);
  const drag = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  const titleId = useId();
  const helpId = useId();
  const keysId = useId();
  const printId = useId();
  const sourceSize = { widthPx: source.width, heightPx: source.height };
  const [view, setView] = useState<CropView>(() => initialView(sourceSize, target));
  // The turned source: the crop, the 2 canvases and the JPEG of the host use it.
  const picture = useMemo(() => rotatedSourceOf(source, view.rotation), [source, view.rotation]);
  const size = { widthPx: picture.width, heightPx: picture.height };
  const crop = view.crop;
  const help = t(
    lang,
    kind === 'signature' ? 'upload.crop.helpSignature' : 'upload.crop.helpPhoto',
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    canvasRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    for (const canvas of [canvasRef.current, printRef.current]) {
      const context = canvas?.getContext('2d');
      if (context != null) drawCrop(context, picture, crop, target);
    }
  }, [picture, crop, target]);

  const move = (change: { dx?: number; dy?: number; zoomBy?: number }): void => {
    setView((before) => ({ ...before, crop: moveCrop(before.crop, change, size, target) }));
  };

  const rotate = (by: 90 | -90): void => {
    setView((before) => rotateView(before, by, sourceSize, target));
  };

  const reset = (): void => {
    setView(initialView(sourceSize, target));
  };

  // The dialog closes first: the browser gives the focus back to the element of before.
  const answer = (confirm: boolean): void => {
    if (answered.current) return;
    answered.current = true;
    dialogRef.current?.close();
    if (confirm) onConfirm(crop, picture);
    else onCancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    const share = event.shiftKey ? 0.1 : 0.01;
    const stepX = picture.width * share;
    const stepY = picture.height * share;
    // The picture moves with the key: the crop area moves the other way.
    const moves: Record<string, { dx?: number; dy?: number; zoomBy?: number }> = {
      ArrowLeft: { dx: stepX },
      ArrowRight: { dx: -stepX },
      ArrowUp: { dy: stepY },
      ArrowDown: { dy: -stepY },
      '+': { zoomBy: ZOOM_STEP },
      '=': { zoomBy: ZOOM_STEP },
      '-': { zoomBy: 1 / ZOOM_STEP },
      _: { zoomBy: 1 / ZOOM_STEP },
    };
    const change = Object.hasOwn(moves, event.key) ? moves[event.key] : undefined;
    if (change !== undefined) {
      event.preventDefault();
      move(change);
      return;
    }
    const turns: Record<string, () => void> = {
      '[': () => {
        rotate(-90);
      },
      ']': () => {
        rotate(90);
      },
      '0': reset,
    };
    const turn = Object.hasOwn(turns, event.key) ? turns[event.key] : undefined;
    if (turn !== undefined) {
      event.preventDefault();
      turn();
      return;
    }
    // Enter on a button presses that button; Enter elsewhere uses the crop area.
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      answer(true);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>): void => {
    const last = drag.current;
    if (last?.id !== event.pointerId) return;
    const shown = event.currentTarget.getBoundingClientRect();
    if (shown.width === 0 || shown.height === 0) return;
    const area = cropArea(crop, size, target);
    // The picture follows the pointer: 1 screen pixel is area.w / shown.width source pixels.
    move({
      dx: (-(event.clientX - last.x) * area.w) / shown.width,
      dy: (-(event.clientY - last.y) * area.h) / shown.height,
    });
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onPointerEnd = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (drag.current?.id === event.pointerId) drag.current = undefined;
  };

  return (
    <dialog
      ref={dialogRef}
      className="rb-modal rb-crop"
      aria-labelledby={titleId}
      aria-describedby={helpId}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        // Escape: the dialog closes through answer(false).
        event.preventDefault();
        answer(false);
      }}
    >
      <div className="rb-modal-head">
        <h2 id={titleId}>
          {t(lang, kind === 'signature' ? 'upload.crop.titleSignature' : 'upload.crop.title')}
        </h2>
      </div>
      <div className="rb-modal-body">
        <p id={helpId}>{help}</p>
        <p id={keysId}>{t(lang, 'upload.crop.keysAll')}</p>
        {applicantName === undefined ? null : (
          <p className="rb-crop-name">{t(lang, 'upload.applicantName', { name: applicantName })}</p>
        )}
        <div className="rb-crop-stage">
          <canvas
            ref={canvasRef}
            className={
              kind === 'signature' ? 'rb-crop-canvas rb-crop-canvas-sign' : 'rb-crop-canvas'
            }
            width={target.widthPx * VIEW_SCALE}
            height={target.heightPx * VIEW_SCALE}
            tabIndex={0}
            role="application"
            aria-label={t(lang, 'upload.crop.area')}
            aria-describedby={keysId}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
          />
          <CropGuide kind={kind} />
        </div>
        <figure className="rb-crop-printbox">
          <canvas
            ref={printRef}
            className={
              kind === 'signature'
                ? 'rb-crop-print rb-crop-print-sign'
                : 'rb-crop-print rb-crop-print-photo'
            }
            width={target.widthPx * VIEW_SCALE}
            height={target.heightPx * VIEW_SCALE}
            role="img"
            aria-labelledby={printId}
          />
          <figcaption id={printId}>{t(lang, 'upload.crop.printPreview')}</figcaption>
          <p className="rb-crop-print-note">{t(lang, 'upload.crop.previewSmaller')}</p>
        </figure>
        {caution === undefined ? null : (
          <p className="rb-crop-caution">
            <strong>{t(lang, 'upload.caution.lead')}</strong> {caution}
          </p>
        )}
      </div>
      <div className="rb-modal-foot rb-crop-foot">
        <button
          type="button"
          className="rb-btn rb-btn-secondary"
          onClick={() => {
            rotate(-90);
          }}
        >
          {t(lang, 'upload.crop.rotateLeft')}
        </button>
        <button
          type="button"
          className="rb-btn rb-btn-secondary"
          onClick={() => {
            rotate(90);
          }}
        >
          {t(lang, 'upload.crop.rotateRight')}
        </button>
        <button type="button" className="rb-btn rb-btn-secondary" onClick={reset}>
          {t(lang, 'upload.crop.reset')}
        </button>
        <button
          type="button"
          className="rb-btn rb-btn-secondary"
          onClick={() => {
            move({ zoomBy: 1 / ZOOM_STEP });
          }}
        >
          {t(lang, 'upload.crop.zoomOut')}
        </button>
        <button
          type="button"
          className="rb-btn rb-btn-secondary"
          onClick={() => {
            move({ zoomBy: ZOOM_STEP });
          }}
        >
          {t(lang, 'upload.crop.zoomIn')}
        </button>
        <button
          type="button"
          className="rb-btn rb-btn-tertiary"
          onClick={() => {
            answer(false);
          }}
        >
          {t(lang, 'upload.crop.cancel')}
        </button>
        <button
          type="button"
          className="rb-btn rb-btn-primary"
          onClick={() => {
            answer(true);
          }}
        >
          {t(lang, kind === 'signature' ? 'upload.crop.useSignature' : 'upload.crop.usePhoto')}
        </button>
      </div>
    </dialog>
  );
}
