// The subpath `@prb/drive-config/recorder`: the process that records a sent draft with the login
// prb_recorder (R1-108). Only `apps/recorder` imports it, never the API, the OTP service or the
// worker.
export { loadRecorderSettings } from './recorder/settings.js';
export type { RecorderSettings } from './recorder/settings.js';
export { RecorderRefused, openRecorder } from './recorder/run.js';
export type { Recorder, RecorderDeps, RecorderLog, RunResult } from './recorder/run.js';
