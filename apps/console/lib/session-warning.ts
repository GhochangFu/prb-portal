// The plan and the texts of the warning before the end of the staff session (R1-52). Pure
// functions: the component SessionWarning sets the timers from the plan.
import { TEXT } from './messages';

/** The answer of GET /admin/v1/session and POST /admin/v1/session/extend. */
export interface SessionEnd {
  expiresInSeconds: number;
  /** idle: the idle end comes first ("Stay signed in" can extend); absolute: the time limit. */
  endsBy: 'idle' | 'absolute';
}

export interface WarningPlan {
  /** The seconds from now to the show time of the dialog (0: show now). */
  showAfterSeconds: number;
  /** The seconds from now to the end of the session. */
  endAfterSeconds: number;
  /** True when "Stay signed in" can extend the session (only the idle end). */
  canStay: boolean;
  /** False when the session has already ended: no dialog. */
  show: boolean;
}

/** The plan of the dialog for the end of the session and the warning time of the setting. */
export function warningPlan(end: SessionEnd, warningSeconds: number): WarningPlan {
  const endAfterSeconds = Math.max(0, end.expiresInSeconds);
  return {
    showAfterSeconds: Math.max(0, endAfterSeconds - warningSeconds),
    endAfterSeconds,
    canStay: end.endsBy === 'idle',
    show: endAfterSeconds > 0,
  };
}

/** The time to the end in plain words: the minutes rounded up, or "less than 1 minute". */
export function warningTimeText(seconds: number): string {
  if (seconds < 60) return 'less than 1 minute';
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/** The text of the dialog for the end of the session. */
export function warningText(end: SessionEnd): string {
  const text = end.endsBy === 'idle' ? TEXT.warningText : TEXT.warningAbsolute;
  return text.replace('<time>', warningTimeText(end.expiresInSeconds));
}
