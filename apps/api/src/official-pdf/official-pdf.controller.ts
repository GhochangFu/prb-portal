// The routes of the official PDF ("Information to applicants") of an advertisement in the admin group
// (R1-131, design §8.4, §10, §12.1 and §16). The reads need config.read for the drive of the path,
// the changes need config.publish: StaffGuard checks it before the service runs. The actor is the
// account that StaffGuard read for this request, never a value of the browser.
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { IsIn } from 'class-validator';
import { parseDeclaredFile } from '../application/file-body.js';
import { ReasonBody, noQuery } from '../drive-publish/drive-publish.dto.js';
import { RequirePermission } from '../staff/access.decorators.js';
import {
  OfficialPdfService,
  type FileLink,
  type OfficialPdfBody,
  type PdfStateBody,
  type PdfUploadLink,
} from './official-pdf.service.js';

const OF_DRIVE = { kind: 'drive', drive: 'driveCode' } as const;

/** The reason, and the state that the person saw: another value gives 400. */
class RemoveBody extends ReasonBody {
  @IsIn(['waiting', 'public'])
  state!: 'waiting' | 'public';
}

@Controller('admin/v1/drives/:driveCode/official-pdf')
export class OfficialPdfController {
  constructor(@Inject(OfficialPdfService) private readonly pdfs: OfficialPdfService) {}

  @RequirePermission('config.read', OF_DRIVE)
  @Get()
  read(@Req() req: Request, @Param('driveCode') driveCode: string): Promise<OfficialPdfBody> {
    noQuery(req);
    return this.pdfs.read(req, driveCode);
  }

  @RequirePermission('config.read', OF_DRIVE)
  @Get(':uploadId/link')
  link(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
  ): Promise<FileLink> {
    noQuery(req);
    return this.pdfs.readLink(req, driveCode, uploadId);
  }

  @RequirePermission('config.publish', OF_DRIVE)
  @Post('uploads')
  @HttpCode(200)
  upload(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<PdfUploadLink> {
    noQuery(req);
    const declared = parseDeclaredFile(body);
    if (declared === null) throw new BadRequestException();
    return this.pdfs.issueLink(req, driveCode, declared);
  }

  @RequirePermission('config.publish', OF_DRIVE)
  @Post(':uploadId/confirm')
  @HttpCode(200)
  confirm(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
  ): Promise<PdfStateBody> {
    noQuery(req);
    return this.pdfs.confirm(req, driveCode, uploadId);
  }

  @RequirePermission('config.publish', OF_DRIVE)
  @Post(':uploadId/approve')
  @HttpCode(200)
  approve(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
  ): Promise<PdfStateBody> {
    noQuery(req);
    return this.pdfs.approve(req, driveCode, uploadId);
  }

  @RequirePermission('config.publish', OF_DRIVE)
  @Post(':uploadId/remove')
  @HttpCode(200)
  remove(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
    @Body() body: RemoveBody,
  ): Promise<PdfStateBody> {
    noQuery(req);
    return this.pdfs.remove(req, driveCode, uploadId, body.state, body.reason);
  }
}
