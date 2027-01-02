// The client of the control server of services.ts. Each call gives the time of the clock of M.
import type { ActorRole } from '@prb/audit';
import type {
  ControlOp,
  ControlValues,
  EditName,
  Fault,
  PublicDriveAnswer,
  RecorderRun,
} from './services';
import { readState } from './state';

function controlUrl(): string {
  const value = readState()?.env.PRB_E2E_CONTROL_URL;
  if (value === undefined || value === '') {
    throw new Error('PRB_E2E_CONTROL_URL is not set: the setup project admin-setup did not run');
  }
  return value;
}

// The answer of the control server: { nowMs } and the values of the operation.
async function answerOf(op: ControlOp): Promise<{ nowMs: number } & ControlValues> {
  const res = await fetch(controlUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(op),
  });
  if (res.status !== 200) throw new Error(`control ${op.op}: ${await res.text()}`);
  return (await res.json()) as { nowMs: number } & ControlValues;
}

export async function send(op: ControlOp): Promise<number> {
  return (await answerOf(op)).nowMs;
}

// The actor of a store step of the publish (R1-29).
export interface StepActor {
  id: string;
  role: ActorRole;
}

export interface Control {
  send(op: ControlOp): Promise<number>;
  now(): Promise<number>; // the time of the clock of M (ms)
  clock(fixedMs: number | null): Promise<void>; // null: the real clock
  mStop(): Promise<void>;
  mStart(env?: Record<string, string>): Promise<void>; // the default settings with these changes
  // R1-173: writes the result of the virus scan of a file (THREATS_FOUND, NO_THREATS_FOUND).
  fileScan(key: string, value: string): Promise<void>;
  redisStop(): Promise<void>;
  redisStart(): Promise<void>;
  fault(fault: Fault): Promise<void>; // the next matching request to the forwarder
  faultClear(): Promise<void>;
  reset(): Promise<void>;
  // R1-29: the store steps of the publish with the actor, in the services process (the publish of
  // a corrigendum reads the fake port of M there). A refusal of the store fails the call.
  drivePrepare(code: string, version: number, by: StepActor): Promise<void>;
  driveApprove(code: string, version: number, by: StepActor): Promise<void>;
  drivePublish(code: string, version: number, by: StepActor): Promise<void>;
  // Records the next version of a drive with the edit of the name (the drive must be ready).
  recordEdited(code: string, version: number, edit: EditName): Promise<void>;
  // The fake port of M gives 1 more application of the drive (a copy of A-0001 with the ID).
  addApplication(code: string, applicationId: string): Promise<void>;
  // R1-45: the code of the last job of the reset template to the e-mail (the recorder of M).
  resetCode(email: string): Promise<string>;
  // R1-108: 1 run of the recorder with the login prb_recorder.
  recorderRun(): Promise<RecorderRun>;
  // The operator step: makes the database of the drive. A drive that exists fails the call.
  createDrive(code: string): Promise<void>;
  // The drives of the public list, by drive code.
  publicDrives(): Promise<PublicDriveAnswer[]>;
}

function driveStep(
  step: 'prepare' | 'approve' | 'publish',
  driveCode: string,
  version: number,
  by: StepActor,
): Promise<number> {
  return send({ op: 'drive-step', step, driveCode, version, actorId: by.id, actorRole: by.role });
}

export const control: Control = {
  send,
  now: () => send({ op: 'now' }),
  clock: async (fixedMs) => {
    await send({ op: 'clock', fixedMs });
  },
  mStop: async () => {
    await send({ op: 'm-stop' });
  },
  mStart: async (env) => {
    await send(env === undefined ? { op: 'm-start' } : { op: 'm-start', env });
  },
  fileScan: async (key, value) => {
    await send({ op: 'file-scan', key, value });
  },
  redisStop: async () => {
    await send({ op: 'redis-stop' });
  },
  redisStart: async () => {
    await send({ op: 'redis-start' });
  },
  fault: async (fault) => {
    await send({ op: 'fault', ...fault });
  },
  faultClear: async () => {
    await send({ op: 'fault-clear' });
  },
  reset: async () => {
    await send({ op: 'reset' });
  },
  drivePrepare: async (code, version, by) => {
    await driveStep('prepare', code, version, by);
  },
  driveApprove: async (code, version, by) => {
    await driveStep('approve', code, version, by);
  },
  drivePublish: async (code, version, by) => {
    await driveStep('publish', code, version, by);
  },
  recordEdited: async (code, version, edit) => {
    await send({ op: 'drive-record', driveCode: code, version, edit });
  },
  addApplication: async (code, applicationId) => {
    await send({ op: 'app-add', driveCode: code, applicationId });
  },
  resetCode: async (email) => {
    const { code } = await answerOf({ op: 'reset-code', email });
    if (code === undefined) throw new Error('control reset-code: no code');
    return code;
  },
  recorderRun: async () => {
    const { run } = await answerOf({ op: 'recorder-run' });
    if (run === undefined) throw new Error('control recorder-run: no result');
    return run;
  },
  createDrive: async (code) => {
    await send({ op: 'create-drive', code });
  },
  publicDrives: async () => {
    const { drives } = await answerOf({ op: 'public-drives' });
    if (drives === undefined) throw new Error('control public-drives: no list');
    return drives;
  },
};
