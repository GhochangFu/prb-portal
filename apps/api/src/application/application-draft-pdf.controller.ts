// The routes of the draft PDF (R1-153): ask, state, open and confirm. LoginGuard checks the session
// cookie, and the Origin of each POST. No route takes an account ID or an application ID. Each other
// method of the 4 paths gives 404 after the guard, as the other routes of the application.
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApplicationDraftPdfService,
  type DraftPdfAnswer,
  type DraftPdfLink,
} from './application-draft-pdf.service.js';

@Controller('candidate/v1/drives/:driveCode/application/draft-pdf')
export class ApplicationDraftPdfController {
  constructor(
    @Inject(ApplicationDraftPdfService) private readonly drafts: ApplicationDraftPdfService,
  ) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  ask(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<DraftPdfAnswer> {
    return this.drafts.ask(req, driveCode, body);
  }

  @Get(':draftPdfId')
  @Header('Cache-Control', 'no-store')
  read(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('draftPdfId') id: string,
  ): Promise<DraftPdfAnswer> {
    return this.drafts.read(req, driveCode, id);
  }

  @Post(':draftPdfId/open')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  open(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('draftPdfId') id: string,
  ): Promise<DraftPdfLink> {
    return this.drafts.open(req, driveCode, id);
  }

  @Post(':draftPdfId/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  confirm(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('draftPdfId') id: string,
    @Body() body: unknown,
  ): Promise<DraftPdfAnswer> {
    return this.drafts.confirm(req, driveCode, id, body);
  }

  @Get()
  getRoot(): never {
    throw new NotFoundException();
  }

  @Put()
  putRoot(): never {
    throw new NotFoundException();
  }

  @Patch()
  patchRoot(): never {
    throw new NotFoundException();
  }

  @Delete()
  deleteRoot(): never {
    throw new NotFoundException();
  }

  @Post(':draftPdfId')
  postOne(): never {
    throw new NotFoundException();
  }

  @Put(':draftPdfId')
  putOne(): never {
    throw new NotFoundException();
  }

  @Patch(':draftPdfId')
  patchOne(): never {
    throw new NotFoundException();
  }

  @Delete(':draftPdfId')
  deleteOne(): never {
    throw new NotFoundException();
  }

  @Get(':draftPdfId/open')
  getOpen(): never {
    throw new NotFoundException();
  }

  @Put(':draftPdfId/open')
  putOpen(): never {
    throw new NotFoundException();
  }

  @Patch(':draftPdfId/open')
  patchOpen(): never {
    throw new NotFoundException();
  }

  @Delete(':draftPdfId/open')
  deleteOpen(): never {
    throw new NotFoundException();
  }

  @Get(':draftPdfId/confirm')
  getConfirm(): never {
    throw new NotFoundException();
  }

  @Put(':draftPdfId/confirm')
  putConfirm(): never {
    throw new NotFoundException();
  }

  @Patch(':draftPdfId/confirm')
  patchConfirm(): never {
    throw new NotFoundException();
  }

  @Delete(':draftPdfId/confirm')
  deleteConfirm(): never {
    throw new NotFoundException();
  }
}
