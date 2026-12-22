# R1-101 Late Close Event of the Modal and Ports of the Test Containers Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-101-late-close-test-ports.test-cases.md](R1-101-late-close-test-ports.test-cases.md).

**Goal:** Repair the causes of 2 intermittent CI failures. The first is a fault of the product code:
the session warning can go away without an action of the user. The second is a fault of the test
helpers: a test container cannot get its port.

The repairs were on the branch before this plan. The owner decided on 2026-12-22 to complete the
pull request with both repairs in it.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Count the own closes.** The `Modal` counts its own `dialog.close()` calls and ignores 1 `close` event for each. Chromium sends 1 event for each close, in order. A rule "ignore the event while the dialog is open" is not sufficient: the event can come before the effect opens it again. |
| P2  | **Escape does not change.** Each `cancel` event and each close by the browser calls `onClose`, as before. When the host keeps the dialog open, the second Escape gives 2 calls (`cancel` and `close`). This was so before the repair, and it stays.                                           |
| P3  | **The browser test uses the UI gallery**, not the console: there the race occurs each time. The fixture `modal` gets the query `host=keep`, so the number of fixtures does not change.                                                                                                        |
| P4  | **Test ports below the range of the system.** `freePort()` gives a port from 20000 to 32767. The system does not give these ports to outgoing connections or to `listen(0)`.                                                                                                                  |
| P5  | **1 owner for each port.** The process holds the UDP port of the same number until it ends, so 2 test processes do not get the same port. There is no new try of a failed container start.                                                                                                    |
| P6  | **1 helper.** The 5 copies of `freePort()` go away. A test of `packages/repo-tests` refuses a new copy.                                                                                                                                                                                       |
| P7  | **TC-R1-52-31 stays as it is**: no retry, no wait and no longer time limit.                                                                                                                                                                                                                   |

## Tasks

- [x] **Task 1:** the 2 unit tests TC-R1-52-31 (red), then the repair in
      `packages/ui/src/content/Modal.tsx`.
- [x] **Task 2:** TC-R1-01-102 and TC-R1-01-103 (red), then `packages/testing/src/free-port.ts` and
      the removal of the copies.
- [x] **Task 3:** the tests in Chromium TC-R1-101-01 to TC-R1-101-03 with the fixture of P3. **TDD
      exception:** the repair of Task 1 was already on the branch, so there is no `test(red)` commit
      before the code. In its place, the tests ran against the `Modal.tsx` of `main`: the results are
      in the pull request.
- [x] **Task 4:** the item gate, and the repair of its findings. The first run passed with 3 nits: 2
      are repaired, and the third is the TDD exception of Task 3.
