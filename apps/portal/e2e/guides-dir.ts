// The folder of the guides in the e2e tests (R1-144): the portal reads it (GUIDES_DIR), and the test of
// the guide script writes it.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const E2E_GUIDES_DIR = join(tmpdir(), 'prb-e2e-guides');
