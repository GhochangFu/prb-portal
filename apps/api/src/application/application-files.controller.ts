// The routes of the files of the draft (R1-15 lead decision L4). They need a session: LoginGuard
// checks the session cookie, and the Origin for each change. The account ID comes only from the
// session; no route has an account ID or an object key.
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
import { ApplicationFilesService, type ReadLink } from './application-files.service.js';
import type { UploadLink } from './file-upload.js';

// The largest body of a link request or a confirm, in bytes (TC-R1-15-11).
export const BODY_LIMIT_BYTES = 1024;

// The length of the body: the header Content-Length, or with no header the length of the JSON
// text of the parsed body.
export function bodyLengthOf(req: Request, body: unknown): number {
  const header = req.get('content-length');
  if (header !== undefined && /^[0-9]{1,10}$/.test(header)) return Number(header);
  const text = JSON.stringify(body) as string | undefined;
  return text === undefined ? 0 : Buffer.byteLength(text);
}

@Controller('candidate/v1/drives/:driveCode/application')
export class ApplicationFilesController {
  constructor(@Inject(ApplicationFilesService) private readonly files: ApplicationFilesService) {}

  // The upload link: 201 with the link.
  @Post('files')
  @HttpCode(201)
  issue(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<UploadLink> {
    if (bodyLengthOf(req, body) > BODY_LIMIT_BYTES) throw new PayloadTooLargeException();
    return this.files.issueLink(req, driveCode, body);
  }

  // The confirm after the upload: 200 with the view of the draft.
  @Post('files/:uploadId/confirm')
  @HttpCode(200)
  confirm(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    if (bodyLengthOf(req, body) > BODY_LIMIT_BYTES) throw new PayloadTooLargeException();
    return this.files.confirm(req, driveCode, uploadId, body);
  }

  // The read link of the checked file of a slot: 200 with the link.
  @Get('files/:slot/link')
  readLink(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('slot') slot: string,
  ): Promise<ReadLink> {
    return this.files.readLink(req, driveCode, slot);
  }
}
