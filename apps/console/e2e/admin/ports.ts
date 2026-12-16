// The ports and the fixed values of the e2e tests of the admin console (R1-24, planner decision
// D14). The ports 3100, 3101, 3103, 3104 and 3105 are in use by the e2e tests of apps/portal and
// apps/ui-gallery. This file has no import: Node.js runs it itself (console-server.ts, services.ts).

// The one-origin proxy: the origin of the browser (the load balancer of design §16.1).
export const ORIGIN_PORT = 3102;
// next start (or next dev) of the console.
export const NEXT_PORT = 3106;
// The admin group M.
export const API_PORT = 3107;
// The forwarder to M: ADMIN_API_URL of the console server. It can give a fault (TC-R1-24-71).
export const TAP_PORT = 3108;
// The control server of the services (control.ts).
export const CONTROL_PORT = 3109;
// The file store S of the helpdesk (R1-25): a fixed port, as the console server reads the origin
// of the store (FILES_S3_PUBLIC_ENDPOINT) at its start, before services.ts starts the store. Not
// 3110 or 3111 (apps/portal).
export const FILES_PORT = 3112;
// FILES_S3_PUBLIC_ENDPOINT of M and of the console server: the origin of the signed links.
export const FILES_ORIGIN = `http://127.0.0.1:${String(FILES_PORT)}`;
// The origin of the browser: CONSOLE_ORIGIN of M (NODE_ENV=test allows http:).
export const E2E_ORIGIN = `http://127.0.0.1:${String(ORIGIN_PORT)}`;
// T0 of the test-case file: 15:30 IST.
export const T0 = Date.parse('2026-12-08T10:00:00.000Z');
// The User-Agent of each request of the tests.
export const UA = 'prb-test/1.0';
// R1-29: the 4 drives of drives/ that the services record (version 1), and the highest version of
// kp_cons_2024 at the start (the versions 2 and 3 of the test-case file).
export const CONFIG_DRIVES = ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'];
export const BASE_HIGHEST = 3;
