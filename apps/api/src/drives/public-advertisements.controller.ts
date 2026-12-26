// The public advertisements of the published drives (R1-103), for a page with no session. Only the
// GETs are public. The list gives all of them: it reads no query parameter, no path parameter, no body
// and no cookie, and it changes no data. The second GET gives a short link to the official PDF of 1
// advertisement (R1-131): the drive code is only compared with the codes of the published drives.
import {
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { PublicAdvertisementsResponse } from '@prb/eligibility';
import type { Request } from 'express';
import { Public } from '../common/public.decorator.js';
import { PublicDrivesService, type PublicPdfLink } from './public-drives.service.js';

@Controller('candidate/v1/public/advertisements')
export class PublicAdvertisementsController {
  constructor(@Inject(PublicDrivesService) private readonly drives: PublicDrivesService) {}

  @Public()
  @Get()
  list(@Req() req: Request): Promise<PublicAdvertisementsResponse> {
    return this.drives.advertisements(req);
  }

  @Public()
  @Get(':driveCode/official-pdf')
  officialPdf(@Req() req: Request, @Param('driveCode') driveCode: string): Promise<PublicPdfLink> {
    return this.drives.officialPdfLink(req, driveCode);
  }

  // The methods that change data: LoginGuard checks the Origin and the session first, then 404 (as
  // in drive-list.controller.ts).
  @Post()
  post(): never {
    throw new NotFoundException();
  }

  @Put()
  put(): never {
    throw new NotFoundException();
  }

  @Patch()
  patch(): never {
    throw new NotFoundException();
  }

  @Delete()
  delete(): never {
    throw new NotFoundException();
  }
}
