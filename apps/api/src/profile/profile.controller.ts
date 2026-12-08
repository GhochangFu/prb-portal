// The profile routes (R1-12). They need a session: LoginGuard checks the session cookie. The
// account ID comes only from the session.
import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { ProfileView } from '@prb/profile';
import type { Request } from 'express';
import { ProfileService } from './profile.service.js';

@Controller('candidate/v1/profile')
export class ProfileController {
  constructor(@Inject(ProfileService) private readonly profiles: ProfileService) {}

  @Get()
  profile(@Req() req: Request): Promise<ProfileView> {
    return this.profiles.read(req);
  }
}
