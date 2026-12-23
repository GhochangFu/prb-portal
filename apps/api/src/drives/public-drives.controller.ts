// The public list of the published drives (R1-97), for a page with no session. Only the GET is
// public. It reads no query parameter, no path parameter, no body and no cookie, and it changes no
// data.
import {
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { PublicDrivesResponse } from '@prb/eligibility';
import type { Request } from 'express';
import { Public } from '../common/public.decorator.js';
import { PublicDrivesService } from './public-drives.service.js';

@Controller('candidate/v1/public/drives')
export class PublicDrivesController {
  constructor(@Inject(PublicDrivesService) private readonly drives: PublicDrivesService) {}

  @Public()
  @Get()
  list(@Req() req: Request): Promise<PublicDrivesResponse> {
    return this.drives.list(req);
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
