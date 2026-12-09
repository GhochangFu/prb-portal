// The profile routes (R1-12). They need a session: LoginGuard checks the session cookie, and the
// Origin for each change. The account ID comes only from the session. Each change answers 200 with
// the profile view.
import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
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

  @Put('personal')
  personal(@Req() req: Request, @Body() body: unknown): Promise<ProfileView> {
    return this.profiles.savePersonal(req, body);
  }

  @Put('address')
  address(@Req() req: Request, @Body() body: unknown): Promise<ProfileView> {
    return this.profiles.saveAddress(req, body);
  }

  @Put('education')
  education(@Req() req: Request, @Body() body: unknown): Promise<ProfileView> {
    return this.profiles.saveEducation(req, body);
  }

  @Put('languages')
  languages(@Req() req: Request, @Body() body: unknown): Promise<ProfileView> {
    return this.profiles.saveLanguages(req, body);
  }

  @Put('aadhaar')
  aadhaar(@Req() req: Request, @Body() body: unknown): Promise<ProfileView> {
    return this.profiles.saveAadhaar(req, body);
  }
}
