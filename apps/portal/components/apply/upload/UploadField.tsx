'use client';
// 1 file of the upload step (R1-15, design §12.1): FileUpload of @prb/ui with the rules of the
// slot. A photo or a signature: the source check, the crop dialog, a canvas of exactly the pixel
// size of the drive and the JPEG of the browser within the KB limits. A document: the check of the
// type and the size. An error of a check shows at once and sends no request. Then useUpload sends
// the file. There is no "Remove" (L7): a new file replaces the old one.
import type { DraftFile, SlotLimits } from '@prb/application/form';
import { FileUpload, t, type Lang } from '@prb/ui';
import { useEffect, useRef, useState, type FocusEvent, type ReactElement } from 'react';
import { useAnnounce } from '../ApplyLive';
import { CropDialog, drawCrop, type CropSource } from './CropDialog';
import { fileSizeText } from './messages';
import type { CropState } from './crop-math';
import { encodeWithinLimits } from './encode';
import { FilePreview } from './FilePreview';
import { fieldIdOf, kindOf, specOf } from './slot';
import { checkDocumentSource, checkImageSource } from './source';
import { useUpload, type UploadQueue } from './useUpload';

/** The sources of a photo or a signature (the browser makes the JPEG). */
const IMAGE_ACCEPT = 'image/jpeg,image/png';

type Encoded =
  { ok: true; blob: Blob } | { ok: false; code: 'too_small' | 'too_large'; sizeBytes: number };

/** The crop area on a canvas of exactly the target size, as a JPEG within the KB limits. */
async function encodeCrop(
  source: CanvasImageSource & CropSource,
  crop: CropState,
  limits: SlotLimits,
): Promise<Encoded> {
  const canvas = document.createElement('canvas');
  canvas.width = limits.widthPx ?? source.width;
  canvas.height = limits.heightPx ?? source.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no_canvas');
  drawCrop(context, source, crop, { widthPx: canvas.width, heightPx: canvas.height });
  let lastSize = 0;
  const result = await encodeWithinLimits(
    (quality) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (blob === null) {
              reject(new Error('no_blob'));
              return;
            }
            lastSize = blob.size;
            resolve(blob);
          },
          'image/jpeg',
          quality,
        );
      }),
    limits,
  );
  return result.ok ? { ok: true, blob: result.blob } : { ...result, sizeBytes: lastSize };
}

export interface UploadFieldProps {
  lang: Lang;
  driveCode: string;
  /** The last date of the drive: the text of the notice after a refusal drive_not_open. */
  closesAt: string;
  /** true: the candidate can change some answers after the submit (R1-97). */
  editLater: boolean;
  file: DraftFile;
  /** The error of "Save and continue" for a missing file: the field shows it too. */
  missing?: string | undefined;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  onChecked: (slot: string) => void;
  /** Tells the step the error text that the field shows now for an upload or a check; undefined when it shows none. */
  onError?: ((slot: string, message: string | undefined) => void) | undefined;
  /**
   * The field in a picture card (R1-60, revamp §8.1, §8.2): the card shows the title, the chips and
   * the caution; FileUpload is headless. With no `card` the markup of R1-15 does not change.
   */
  card?: PictureCardField | undefined;
}

/** The parts of a picture card that its field uses. */
export interface PictureCardField {
  /** The card title (P9): the name of the field group, the crop dialog and the texts. */
  title: string;
  replaceLabel: string;
  /** The ids of the chips and the caution. */
  describedBy: string;
  applicantName: string;
  /** The caution of the crop window ("the frame"; the card keeps the legacy "white box"). */
  caution: string;
}

export function UploadField(props: UploadFieldProps): ReactElement {
  const {
    lang,
    driveCode,
    closesAt,
    editLater,
    file,
    missing,
    queue,
    versionOf,
    setVersion,
    onChecked,
    onError,
    card,
  } = props;
  const kind = kindOf(file.slot);
  const title = card?.title ?? file.label[lang];
  const upload = useUpload({
    lang,
    driveCode,
    closesAt,
    editLater,
    file,
    title,
    queue,
    versionOf,
    setVersion,
    onChecked,
  });
  const announce = useAnnounce();
  const box = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<ImageBitmap | undefined>(undefined);
  // The bitmap of the crop dialog: it is closed before another one takes its place.
  const shown = useRef<ImageBitmap | undefined>(undefined);
  // True from the choice of a picture to the end of its confirm (the read of the source, the crop
  // dialog and the JPEG of the browser): a new choice then is not taken, and the field says why
  // (owner fix 2d). The state shows the text; the ref answers at once.
  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false);
  // The blob: URL of the last crop of this page.
  const [cropped, setCropped] = useState<string | undefined>(undefined);
  // The focus goes to the chooser after the dialog closes.
  const focusAfter = useRef(false);
  // FileUpload has no chooser and no "Try again" in the state uploading. The field box keeps the
  // focus during the upload, and the chooser takes it again when the upload ends.
  const refocus = useRef(false);

  useEffect(
    () => () => {
      if (cropped !== undefined) URL.revokeObjectURL(cropped);
    },
    [cropped],
  );

  // A failed upload or a refused file: no picture of it shows next to the error (owner fix 2c),
  // from the render of the error on. A checked file of the server still shows (FilePreview reads
  // its link). The effect then forgets the crop.
  const shownCrop = upload.state === 'error' ? undefined : cropped;
  useEffect(() => {
    if (upload.state === 'error') setCropped(undefined);
  }, [upload.state]);

  // The error of an upload or a check that the field shows now: the error summary of the step
  // shows it in the link of this field (R1-59 W6).
  const shownError = upload.state === 'error' ? upload.error : undefined;
  useEffect(() => {
    onError?.(file.slot, shownError);
  }, [onError, file.slot, shownError]);

  const chooser = (): HTMLInputElement | null =>
    box.current?.querySelector<HTMLInputElement>('input[type="file"]') ?? null;

  useEffect(() => {
    if (source !== undefined || !focusAfter.current) return;
    chooser()?.focus();
    focusAfter.current = false;
  }, [source]);

  useEffect(() => {
    // Only a focus that was lost (on the body) or that is in this field moves.
    const focused = document.activeElement;
    const here =
      focused === null || focused === document.body || box.current?.contains(focused) === true;
    if (upload.state === 'uploading') {
      if (!here) return;
      refocus.current = true;
      if (focused !== box.current) box.current?.focus();
      return;
    }
    if (!refocus.current) return;
    refocus.current = false;
    if (here) chooser()?.focus();
  }, [upload.state]);

  const setBusyNow = (next: boolean): void => {
    busyNow.current = next;
    setBusy(next);
  };

  const showSource = (bitmap: ImageBitmap | undefined): void => {
    if (shown.current !== undefined && shown.current !== bitmap) shown.current.close();
    shown.current = bitmap;
    setSource(bitmap);
  };

  const openCrop = async (chosen: File): Promise<void> => {
    const limits = file.limits;
    const first = checkImageSource(limits, {
      type: chosen.type,
      sizeBytes: chosen.size,
      widthPx: limits.widthPx ?? 0,
      heightPx: limits.heightPx ?? 0,
    });
    if (first !== null) {
      setBusyNow(false);
      upload.refuse(first, chosen.size);
      return;
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(chosen);
    } catch {
      setBusyNow(false);
      upload.refuse('unreadable');
      return;
    }
    const code = checkImageSource(limits, {
      type: chosen.type,
      sizeBytes: chosen.size,
      widthPx: bitmap.width,
      heightPx: bitmap.height,
    });
    if (code !== null) {
      bitmap.close();
      setBusyNow(false);
      upload.refuse(code, chosen.size);
      return;
    }
    showSource(bitmap);
  };

  const onChoose = (chosen: File): void => {
    // The same file can be chosen again after a cancel.
    const input = chooser();
    if (input !== null) input.value = '';
    if (kind === 'document') {
      const code = checkDocumentSource(file.limits, { type: chosen.type, sizeBytes: chosen.size });
      if (code === null) upload.send(chosen, chosen.type);
      else upload.refuse(code, chosen.size);
      return;
    }
    if (busyNow.current) {
      // A picture is prepared: this file is not taken, and the field says so.
      announce(t(lang, 'upload.preparing', { title }));
      return;
    }
    setBusyNow(true);
    void openCrop(chosen).catch(() => {
      setBusyNow(false);
      upload.refuse('unreadable');
    });
  };

  const onCancel = (): void => {
    focusAfter.current = true;
    showSource(undefined);
    setBusyNow(false);
  };

  const onConfirm = (crop: CropState, picture: CanvasImageSource & CropSource): void => {
    if (source === undefined) return;
    focusAfter.current = true;
    // The bitmap is closed after the JPEG is made (finally), not here.
    shown.current = undefined;
    setSource(undefined);
    // The picture is the source turned in the dialog (R1-60 P12).
    void encodeCrop(picture, crop, file.limits)
      .then((encoded) => {
        if (!encoded.ok) {
          upload.refuse(encoded.code, encoded.sizeBytes);
          return;
        }
        // The preview shows the crop only when the field takes it for the upload.
        if (upload.send(encoded.blob, 'image/jpeg')) {
          setCropped(URL.createObjectURL(encoded.blob));
        }
      })
      .catch(() => {
        upload.refuse('failed');
      })
      .finally(() => {
        source.close();
        setBusyNow(false);
      });
  };

  // A link of the error summary puts the focus on the field: the chooser takes it.
  const onFocus = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && !focusAfter.current) {
      chooser()?.focus();
    }
  };

  const hasPicture =
    kind !== 'document' &&
    (shownCrop !== undefined || file.state === 'checked' || upload.state === 'done');
  const { widthPx, heightPx } = file.limits;
  // A missing file shows its error at the field until an upload of the field starts.
  const missingNow = missing !== undefined && upload.state === 'empty';
  return (
    <div
      id={fieldIdOf(file.slot)}
      ref={box}
      tabIndex={-1}
      role="group"
      aria-label={title}
      onFocus={onFocus}
    >
      <FileUpload
        kind={kind}
        title={title}
        lang={lang}
        spec={specOf(file.limits, lang)}
        accept={kind === 'document' ? file.limits.contentTypes.join(',') : IMAGE_ACCEPT}
        required={file.required}
        name={file.slot}
        state={missingNow ? 'error' : upload.state}
        file={upload.file}
        progress={upload.state === 'uploading' ? upload.progress : undefined}
        error={missingNow ? missing : upload.error}
        onChoose={onChoose}
        removable={false}
        onRetry={upload.canRetry ? upload.retry : undefined}
        replaceLabel={card?.replaceLabel}
        headless={card === undefined ? undefined : true}
        describedBy={card?.describedBy}
        formatSize={card === undefined ? undefined : (bytes: number) => fileSizeText(bytes, lang)}
        preview={
          hasPicture && widthPx !== null && heightPx !== null ? (
            <FilePreview
              lang={lang}
              driveCode={driveCode}
              slot={file.slot}
              title={title}
              widthPx={widthPx}
              heightPx={heightPx}
              src={shownCrop}
            />
          ) : undefined
        }
      />
      {busy && source === undefined ? (
        <p className="rb-hint rb-upload-preparing">{t(lang, 'upload.preparing', { title })}</p>
      ) : null}
      {source === undefined ||
      kind === 'document' ||
      widthPx === null ||
      heightPx === null ? null : (
        <CropDialog
          lang={lang}
          kind={kind}
          source={source}
          target={{ widthPx, heightPx }}
          applicantName={card?.applicantName}
          caution={card?.caution}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}
