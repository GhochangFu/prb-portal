// The routes of the documents of an earlier application (R1-172). They need a session: LoginGuard
// checks the session cookie, and the Origin of the change. The account comes only from the session;
// no route has an account ID, an upload ID or an object key.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
} from '@nestjs/common';
import type { DraftView } from '@prb/application';
import type { Request } from 'express';
import { BODY_LIMIT_BYTES, bodyLengthOf } from './application-files.controller.js';
import {
  EarlierDocumentsService,
  type EarlierDocument,
  type EarlierLink,
} from './earlier-documents.service.js';

@Controller('candidate/v1/drives/:driveCode/application/earlier-documents')
export class EarlierDocumentsController {
  constructor(@Inject(EarlierDocumentsService) private readonly earlier: EarlierDocumentsService) {}

  // The documents that the draft can use: an empty list when the drive does not offer them.
  @Get()
  list(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
  ): Promise<{ documents: EarlierDocument[] }> {
    return this.earlier.list(req, driveCode);
  }

  // The read link of the earlier file of a slot.
  @Get(':slot/link')
  readLink(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('slot') slot: string,
  ): Promise<EarlierLink> {
    return this.earlier.readLink(req, driveCode, slot);
  }

  // The copy of the earlier file and its details into the draft: 200 with the view of the draft.
  @Post(':slot/use')
  @HttpCode(200)
  copy(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('slot') slot: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    if (bodyLengthOf(req, body) > BODY_LIMIT_BYTES) throw new PayloadTooLargeException();
    return this.earlier.copy(req, driveCode, slot, body);
  }
}
