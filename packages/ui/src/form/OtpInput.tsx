'use client';
// 6 one-digit boxes for the one-time password (design system OtpInput, with the words of ux §5.3).
// The props have no code, value or default value: the server never sends an OTP back to the
// browser (design §16). The boxes are not controlled, so the markup never has a `value`.
// The digits show as dots until the candidate shows them (R1-151, a request of the Board). The style
// hides them, not `type="password"`: a password box makes a browser offer to save the OTP, and it
// can stop the fill from an SMS (`one-time-code`).
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { formatNumber, toAsciiDigits, toBengaliDigits } from '../text/format.js';
import { Icon } from '../primitives/Icon.js';
import { useHydrated } from '../shell/useHydrated.js';
import { t, type Lang } from '../text/i18n.js';
import { describedBy, ErrorMessage } from './parts.js';

const LENGTH = 6;
const BOXES = [0, 1, 2, 3, 4, 5] as const;

export interface OtpInputProps {
  /** The masked number or address that the code went to: "+91 98XXXXX210". */
  sentTo: string;
  /** Replaces the line "Sent to {number}". For a flow that must not show a recipient. */
  hint?: string | undefined;
  /** Replaces the legend "Enter the 6-digit OTP": a page with 2 OTP fields gives each a name. */
  legend?: string | undefined;
  lang?: Lang | undefined;
  /** The id of box 1: the error summary links to it (ux §10 3.3.1). Default: a generated id. */
  id?: string | undefined;
  /** The name of each of the 6 inputs; the server joins the 6 values. */
  name?: string | undefined;
  error?: string | undefined;
  /**
   * The id of an error text of the host, for a page with 1 message for 2 OTP fields: the boxes are
   * invalid and box 1 names the text. The field shows no text of its own.
   */
  errorId?: string | undefined;
  /** false: no button for a new code (a page with 2 codes has 1 button for both). Default: true. */
  resend?: boolean | undefined;
  /** Seconds until the candidate can ask for a new code. */
  resendAfter?: number | undefined;
  /** The host changes it after each new code: the count starts again. */
  resendToken?: string | number | undefined;
  onComplete?: ((code: string) => void) | undefined;
  /**
   * Asks for a new code. The button is busy until the host gives a new `resendAfter` or
   * `resendToken`. When it fails (a rejected promise or an error), the busy state ends at once.
   */
  onResend?: (() => unknown) | undefined;
}

/** `m:ss`, or `h:mm:ss` from 1 hour, with Bengali digits on a Bengali page. */
function clock(seconds: number, lang: Lang): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  // From 1 hour the text has the hours (R1-122).
  const text = h === 0 ? `${m}:${s}` : `${h}:${String(m).padStart(2, '0')}:${s}`;
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

export function OtpInput(props: OtpInputProps): ReactElement {
  const { sentTo, lang = 'en', name, error, resendAfter = 0, resendToken } = props;
  const { onComplete, onResend } = props;
  const id = useId();
  const legendId = `${id}-legend`;
  const firstBoxId = props.id ?? `${id}-1`;
  const hintId = `${id}-hint`;
  const errorId = error === undefined ? props.errorId : `${id}-error`;
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const [remaining, setRemaining] = useState(resendAfter);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const hydrated = useHydrated();
  const [shown, setShown] = useState(false);

  // A new code is hidden again.
  useEffect(() => {
    setShown(false);
  }, [resendToken]);

  // A new `resendAfter` or `resendToken` starts the count again and ends the busy state.
  useEffect(() => {
    busyRef.current = false;
    setBusy(false);
    setRemaining(resendAfter);
    if (resendAfter <= 0) return undefined;
    const end = Date.now() + resendAfter * 1000;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [resendAfter, resendToken]);

  function box(index: number): HTMLInputElement | null {
    return boxes.current[index] ?? null;
  }

  function code(): string {
    return BOXES.map((index) => box(index)?.value ?? '').join('');
  }

  function completeIfFull(): void {
    const value = code();
    if (value.length === LENGTH) onComplete?.(value);
  }

  /** Puts `digits` in the boxes from box `from` on, and the focus on the next empty box. */
  function fill(digits: string, from: number): void {
    for (const index of BOXES) {
      const input = box(index);
      if (input !== null && index >= from) input.value = digits[index - from] ?? '';
    }
    box(Math.min(from + digits.length, LENGTH - 1))?.focus();
    completeIfFull();
  }

  // A typed digit moves the focus forward. The full code at once (an autofill) fills the boxes as a
  // paste does. Box 1 has maxlength 6 for this: a browser cuts autofill text to the maxlength. A
  // digit typed into a filled box 1 gives 2 to 5 digits: only the typed digit stays in box 1.
  function handleInput(index: number, event: SyntheticEvent<HTMLInputElement>): void {
    const input = event.currentTarget;
    let digits = toAsciiDigits(input.value)
      .replace(/[^0-9]/g, '')
      .slice(0, LENGTH - index);
    if (digits.length === LENGTH - index && digits.length > 1) {
      fill(digits, index);
      return;
    }
    if (digits.length > 1) {
      const typed = toAsciiDigits((event.nativeEvent as InputEvent).data ?? '');
      digits = /^[0-9]$/.test(typed) ? typed : digits.slice(-1);
    }
    input.value = digits;
    if (digits === '') return;
    box(index + 1)?.focus();
    completeIfFull();
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Backspace' || event.currentTarget.value !== '' || index === 0) return;
    event.preventDefault();
    box(index - 1)?.focus();
  }

  // A paste fills the boxes from box 1 with its digits; each other character is dropped, as when
  // typing ("123456" + a line end, " 123 456 ", "123-456"). A Bengali digit becomes the ASCII digit
  // first, in a paste and when typing. A paste with no digit changes nothing.
  function handlePaste(event: ClipboardEvent<HTMLInputElement>): void {
    event.preventDefault();
    const digits = toAsciiDigits(event.clipboardData.getData('text'))
      .replace(/[^0-9]/g, '')
      .slice(0, LENGTH);
    if (digits !== '') fill(digits, 0);
  }

  function endBusy(): void {
    busyRef.current = false;
    setBusy(false);
  }

  function handleResend(): void {
    if (busyRef.current || remaining > 0) return;
    busyRef.current = true;
    setBusy(true);
    let result: unknown;
    try {
      result = onResend?.();
    } catch (error) {
      endBusy();
      throw error;
    }
    if (result instanceof Promise) result.catch(endBusy);
  }

  const total = formatNumber(LENGTH, lang);
  return (
    <fieldset className="rb-fieldset">
      <legend className="rb-legend" id={legendId}>
        {props.legend ?? t(lang, 'otp.legend')}
      </legend>
      <p className="rb-hint" id={hintId}>
        {props.hint ?? t(lang, 'otp.sentTo', { number: sentTo })}
      </p>
      <div className="rb-otp" data-shown={shown ? '' : undefined}>
        {BOXES.map((index) => (
          <input
            key={index}
            ref={(element) => {
              boxes.current[index] = element;
            }}
            id={index === 0 ? firstBoxId : undefined}
            name={name}
            aria-label={t(lang, 'otp.digit', { n: formatNumber(index + 1, lang), total })}
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={index === 0 ? LENGTH : 1}
            aria-invalid={errorId === undefined ? undefined : 'true'}
            aria-describedby={index === 0 ? describedBy(hintId, errorId) : undefined}
            onInput={(event) => {
              handleInput(index, event);
            }}
            onKeyDown={(event) => {
              handleKeyDown(index, event);
            }}
            onPaste={handlePaste}
          />
        ))}
      </div>
      {error === undefined ? null : (
        <ErrorMessage id={errorId} className="rb-otp-error">
          {error}
        </ErrorMessage>
      )}
      <div className="rb-otp-meta">
        {/* The text does not change: aria-pressed tells the state. The legend names the field. */}
        <button
          type="button"
          className="rb-btn rb-btn-tertiary rb-otp-show"
          hidden={!hydrated}
          aria-pressed={shown}
          aria-describedby={legendId}
          onClick={() => {
            setShown(!shown);
          }}
        >
          <Icon name={shown ? 'eyeOff' : 'eye'} />
          {t(lang, 'otp.show')}
        </button>
        {props.resend === false ? null : (
          <button
            type="button"
            className="rb-btn rb-btn-tertiary"
            disabled={remaining > 0}
            aria-busy={busy ? 'true' : undefined}
            onClick={handleResend}
          >
            {remaining > 0
              ? t(lang, 'otp.resendIn', { time: clock(remaining, lang) })
              : t(lang, 'otp.resend')}
          </button>
        )}
      </div>
    </fieldset>
  );
}
