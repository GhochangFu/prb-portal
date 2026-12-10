// The key acceptance test of R1-40 (lead scope, design §16 and §17.1): with the real flows of the
// candidate, the staff, the OTP service and the worker, no log line, no output line, no span and
// no metric point holds an OTP code, a password, a TOTP value, a recovery code, an Aadhaar number,
// a session or pending cookie, a verification token or a registration ID. A failed search names the
// kind of the value, never the value.
import { SpanStatusCode } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';
import {
  EMAIL,
  IP,
  MOB,
  NAME_BN,
  STAFF_EMAIL,
  captureAll,
  captureOutput,
  kindsIn,
  loggerOf,
  runFailurePaths,
  runFlows,
  startServices,
  type FlowValue,
  type FlowValues,
  type OutputCapture,
  type Services,
} from './no-secret-flows.js';
import { hit } from './hit.js';
import { useSvcWorld, type SvcWorld } from './svc-world.js';

const svc = useSvcWorld({ realClock: false });

const CANARY = 'canary-5531';
const FLOW_LIMIT_MS = 180_000;
const SERVICES = ['prb-api-candidate', 'prb-api-admin', 'prb-otp', 'prb-worker'];
const FORBIDDEN_KEYS = [
  'client.address',
  'user_agent.original',
  'url.full',
  'url.query',
  'enduser.id',
  'http.client_ip',
];

interface Run {
  s: SvcWorld;
  services: Services;
  flows: FlowValues;
  failures: string[];
  text: string;
  logLines: string[];
}

// Starts the 4 services, runs the flows (and the failure paths), and gives the capture X.
async function run(
  options: {
    logLevel?: 'debug';
    failures?: boolean;
    before?: (s: SvcWorld, services: Services) => void;
  } = {},
): Promise<Run> {
  const s = svc();
  if (options.logLevel !== undefined) s.w.configure({ LOG_LEVEL: options.logLevel });
  const output: OutputCapture = captureOutput();
  const services = await startServices(s);
  try {
    options.before?.(s, services);
    const flows = await runFlows(s, services);
    const failures = options.failures === true ? await runFailurePaths(s, services, flows) : [];
    // The last jobs of the worker end before the capture.
    await s.w.idle();
    const { text, logLines } = await captureAll(s, services, output);
    return { s, services, flows, failures, text, logLines };
  } finally {
    output.stop();
    await services.close();
  }
}

// No value of the list is in X; the message names the kinds only.
function expectNoValue(text: string, values: readonly FlowValue[]): void {
  const found = kindsIn(text, values);
  expect(found, `${found.join(', ')} found in the output`).toEqual([]);
}

describe('no secret in a log line, a span or a metric (the real flows)', () => {
  it(
    'TC-R1-40-61 the search finds a canary in each log stream, in a span (attribute, name, status) and in a metric',
    async () => {
      const r = await run({
        before(s, services) {
          for (const logger of [
            loggerOf(services.c),
            loggerOf(services.m),
            loggerOf(services.o),
            services.workerLogger,
          ]) {
            logger.info({ event: 'canary', note: CANARY }, 'canary');
          }
          const telemetry = s.w.handle('prb-api-candidate');
          // The canary in a span attribute, a span name, a span status message and a metric
          // attribute: the capture must read each of these parts.
          const span = telemetry?.tracer.startSpan(`test.${CANARY}`);
          span?.setAttribute('prb.test.canary', CANARY);
          span?.setStatus({ code: SpanStatusCode.ERROR, message: CANARY });
          span?.end();
          telemetry?.meter.createCounter('prb.test.canary').add(1, { 'prb.test.canary': CANARY });
        },
      });
      expect(r.text.split(CANARY).length - 1).toBe(8);
      expect(hit(CANARY, r.text)).toBe(true);
      const lines = r.logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
      for (const [key, value] of [
        ['group', 'candidate'],
        ['group', 'admin'],
        ['service', 'otp'],
        ['service', 'worker'],
      ] as const) {
        expect(
          lines.some((line) => line[key] === value),
          `${key} ${value}`,
        ).toBe(true);
      }
      const names = new Set(r.s.spans().map((span) => span.resource.attributes['service.name']));
      for (const name of SERVICES) expect(names.has(name), name).toBe(true);
    },
    FLOW_LIMIT_MS,
  );

  it(
    'TC-R1-40-60 no OTP, password, TOTP value, recovery code or Aadhaar number is in an output',
    async () => {
      const r = await run();
      expect(r.flows.values.filter((v) => v.kind === 'otp code')).toHaveLength(3);
      expect(r.flows.values.filter((v) => v.kind === 'recovery code')).toHaveLength(30);
      expect(r.s.spans().length).toBeGreaterThan(0);
      expectNoValue(r.text, r.flows.values);
    },
    FLOW_LIMIT_MS,
  );

  it(
    'TC-R1-40-62 no session cookie, pending cookie, verification token or registration ID is in an output',
    async () => {
      const r = await run();
      for (const kind of [
        'session cookie',
        'pending cookie',
        'verification token',
        'registration id',
      ]) {
        expect(
          r.flows.tokens.some((v) => v.kind === kind),
          kind,
        ).toBe(true);
      }
      expectNoValue(r.text, r.flows.tokens);
    },
    FLOW_LIMIT_MS,
  );

  it(
    'TC-R1-40-63 the failure paths write no value',
    async () => {
      const r = await run({ failures: true });
      expect(r.failures).toHaveLength(7);
      const found = r.failures.filter((value) => hit(value, r.text));
      expect(found.length, `${String(found.length)} values of the failure paths found`).toBe(0);
      for (const line of r.logLines) expect(() => JSON.parse(line) as unknown).not.toThrow();
    },
    FLOW_LIMIT_MS,
  );

  it(
    'TC-R1-40-64 the same result with LOG_LEVEL debug',
    async () => {
      const levels: string[] = [];
      const r = await run({
        logLevel: 'debug',
        failures: true,
        before(_s, services) {
          for (const app of [services.c, services.m, services.o]) levels.push(loggerOf(app).level);
          levels.push(services.workerLogger.level);
        },
      });
      // The debug level is on in each service.
      expect(levels).toEqual(['debug', 'debug', 'debug', 'debug']);
      expectNoValue(r.text, [...r.flows.values, ...r.flows.tokens]);
      const found = r.failures.filter((value) => hit(value, r.text));
      expect(found.length, `${String(found.length)} values of the failure paths found`).toBe(0);
    },
    FLOW_LIMIT_MS,
  );

  it(
    'TC-R1-40-53 no personal data is in a metric attribute',
    async () => {
      const r = await run();
      const points = await r.s.points();
      expect(points.length).toBeGreaterThan(0);
      const personal = [MOB, EMAIL, IP, NAME_BN, r.flows.candidateId, STAFF_EMAIL];
      for (const point of points) {
        for (const [key, value] of Object.entries(point.attributes)) {
          expect(FORBIDDEN_KEYS).not.toContain(key);
          const text = JSON.stringify(value);
          for (const data of personal) expect(text.includes(data), key).toBe(false);
        }
      }
    },
    FLOW_LIMIT_MS,
  );
});
