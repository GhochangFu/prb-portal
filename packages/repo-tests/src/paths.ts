import { fileURLToPath } from 'node:url';

// The repository root, from packages/repo-tests/src.
export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
