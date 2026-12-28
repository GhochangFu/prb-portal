# R1-138 The Host of the Console Server in the Browser Tests Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-138-console-test-host.test-cases.md](R1-138-console-test-host.test-cases.md).

**Goal:** The browser tests of the console run the server in the same way as the production image.
Then the 403 page ("You do not have access to this page") and the 404 page of `proxy.ts` cannot
change to "Internal Server Error" by chance.

**Cause:** The tests started `next start --hostname 127.0.0.1`. Next.js 16.4.6 changes a loopback
address in the URL of a request to `localhost`, but not in the address of its own server. It then
compares `http://localhost:3106` with `http://127.0.0.1:3106`, finds 2 different origins, and sends
the rewrite to itself in a new HTTP request. In the CI run 52057824937 that connection broke off
(`Failed to proxy http://localhost:3106/view/no-access Error: read ECONNRESET`), so TC-R1-26-73 got
status 500.

**Production:** The image has `HOSTNAME=0.0.0.0`. The 2 origins are equal, so the rewrite stays in
the server, and this fault cannot occur. A small app with Next.js 16.4.6 and the same rewrite showed
this with `next start` and with the standalone server:

| Host        | `x-middleware-rewrite`                   | Second request |
| ----------- | ---------------------------------------- | -------------- |
| `127.0.0.1` | `http://localhost:<port>/view/no-access` | yes            |
| `localhost` | `/view/no-access`                        | no             |
| `0.0.0.0`   | `/view/no-access`                        | no             |

With `127.0.0.1` and `X-Forwarded-Proto: https`, each rewrite fails, because Next.js sends HTTPS to
its own HTTP port. Do not set `HOSTNAME` of the console image to a loopback address.

The owner asked for the investigation and the repair on 2026-12-27.

## Decisions

| ID  | Decision                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------- |
| P1  | **The tests use `0.0.0.0`, as the image does.** The product code was correct. A retry in the tests would hide the difference. |
| P2  | **`next dev` stays on `127.0.0.1`.** A development server must not be open to the network.                                    |
| P3  | **`proxy.ts` keeps the mark of the second run.** `next dev` needs it. Only its comment changes.                               |

## Tasks

- [x] **Task 1:** TC-R1-138-01 (red), then the host in `apps/console/e2e/admin/console-server.ts` and
      the comment in `apps/console/proxy.ts`.
