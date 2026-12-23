// The routes of the contact change requests (R1-105) in the admin group. The create needs the
// permission candidate.contact_change for all drives (a PRB admin or a super admin). The list, the
// read of 1 request and the cancel need candidate.contact_change_review (a super admin). The actor
// is the account that StaffGuard read for this request. The new values, the proof and each reason
// are only in a POST body (never in a URL or a log line). StaffGuard already checked req.ip, the
// Origin of the console and the Content-Type.
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '../../staff/access.decorators.js';
import { callOf, noHead, noQuery } from './contact-call.js';
import {
  ListQueryDto,
  cancelInputOf,
  createInputOf,
  type CreateAnswer,
  type DetailItem,
  type ListAnswer,
} from './contact-request.dto.js';
import { ContactRequestService } from './contact-request.service.js';
import { decodeListCursor } from './list-cursor.js';
import { ContactReviewService } from './review.service.js';

@Controller('admin/v1/contact-requests')
export class ContactRequestController {
  constructor(
    @Inject(ContactRequestService) private readonly requests: ContactRequestService,
    @Inject(ContactReviewService) private readonly reviews: ContactReviewService,
  ) {}

  @RequirePermission('candidate.contact_change', { kind: 'all' })
  @Post()
  @HttpCode(201)
  create(@Body() body: unknown, @Req() req: Request): Promise<CreateAnswer> {
    noQuery(req);
    return this.requests.create(callOf(req), createInputOf(body));
  }

  @RequirePermission('candidate.contact_change_review', { kind: 'all' })
  @Get()
  list(@Query() query: ListQueryDto, @Req() req: Request): Promise<ListAnswer> {
    noHead(req);
    const open = query.state === 'open';
    if (query.cursor === undefined) return this.reviews.list(callOf(req), { open });
    const after = decodeListCursor(query.cursor, open);
    if (after === undefined) throw new BadRequestException();
    return this.reviews.list(callOf(req), { open, after });
  }

  @RequirePermission('candidate.contact_change_review', { kind: 'all' })
  @Get(':id')
  read(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request): Promise<DetailItem> {
    noHead(req);
    noQuery(req);
    return this.reviews.read(callOf(req), id.toLowerCase());
  }

  @RequirePermission('candidate.contact_change_review', { kind: 'all' })
  @Post(':id/cancel')
  @HttpCode(204)
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<void> {
    noQuery(req);
    return this.reviews.cancel(callOf(req), id.toLowerCase(), cancelInputOf(body).reason);
  }
}
