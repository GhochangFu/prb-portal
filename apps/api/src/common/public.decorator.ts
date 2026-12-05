import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'prb:isPublic';

// Marks a route that a caller without a login can use. Each other route is refused by
// LoginGuard (design §16: each endpoint checks the login on the server).
export const Public = () => SetMetadata(IS_PUBLIC, true);
