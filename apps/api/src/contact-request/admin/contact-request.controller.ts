// The create route of the contact change requests (R1-105) in the admin group. It needs the
// permission candidate.contact_change for all drives (a PRB admin or a super admin). The actor is
// the account that StaffGuard read for this request. The new values and the proof are only in the
// POST body (never in a URL or a log line). StaffGuard already checked req.ip, the Origin of the
// console and the Content-Type.
import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '../../staff/access.decorators.js';
import { callOf, noQuery } from './contact-call.js';
import { createInputOf, type CreateAnswer } from './contact-request.dto.js';
import { ContactRequestService } from './contact-request.service.js';

@Controller('admin/v1/contact-requests')
export class ContactRequestController {
  constructor(@Inject(ContactRequestService) private readonly requests: ContactRequestService) {}

  @RequirePermission('candidate.contact_change', { kind: 'all' })
  @Post()
  @HttpCode(201)
  create(@Body() body: unknown, @Req() req: Request): Promise<CreateAnswer> {
    noQuery(req);
    return this.requests.create(callOf(req), createInputOf(body));
  }
}
