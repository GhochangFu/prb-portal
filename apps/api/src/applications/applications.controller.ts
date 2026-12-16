// The route of "My applications" (R1-23). It needs a session: LoginGuard checks the session
// cookie. The account ID comes only from the session. The route reads no query parameter, no path
// parameter and no body. It changes no data.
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
import type { ApplicationsResponse } from '@prb/summary/applications-response';
import type { Request } from 'express';
import { ApplicationsService } from './applications.service.js';

@Controller('candidate/v1/applications')
export class ApplicationsController {
  constructor(@Inject(ApplicationsService) private readonly applications: ApplicationsService) {}

  @Get()
  list(@Req() req: Request): Promise<ApplicationsResponse> {
    return this.applications.list(req);
  }

  // The methods that change data: NestJS runs no guard for a path with no route, so these handlers
  // let LoginGuard check the Origin and the session first. Then 404 (as the drive list of R1-13).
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
