// The drive list route (R1-13). It needs a session: LoginGuard checks the session cookie. The
// account ID comes only from the session. The route reads no query parameter, no path parameter
// and no body. It changes no data.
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
import type { DriveListResponse } from '@prb/eligibility';
import type { Request } from 'express';
import { DriveListService } from './drive-list.service.js';

@Controller('candidate/v1/drives')
export class DriveListController {
  constructor(@Inject(DriveListService) private readonly drives: DriveListService) {}

  @Get()
  list(@Req() req: Request): Promise<DriveListResponse> {
    return this.drives.list(req);
  }

  // The methods that change data (planner decision P9): NestJS runs no guard for a path with no
  // route, so these handlers let LoginGuard check the Origin and the session first. Then 404.
  // (@All() of NestJS makes 1 route for each HTTP method that Node knows.)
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
