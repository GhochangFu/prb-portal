import { describe, expect, it } from 'vitest';
import { GET } from '../app/api/health/route.js';

describe('GET /api/health', () => {
  it('TC-R1-38-74 (health) the gallery health route returns ok', async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', app: 'ui-gallery' });
  });
});
