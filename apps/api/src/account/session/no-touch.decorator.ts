import { SetMetadata } from '@nestjs/common';

export const NO_SESSION_TOUCH = 'prb:noSessionTouch';

// Marks a route that reads the session but does not move its idle end (GET /session). LoginGuard
// then uses the session with touch false.
export const NoSessionTouch = () => SetMetadata(NO_SESSION_TOUCH, true);
