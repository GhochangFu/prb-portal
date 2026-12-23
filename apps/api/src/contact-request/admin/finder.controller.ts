// The finder routes of the contact change (R1-105, ruling R1) in the admin group: the search for a
// candidate and the page of 1 candidate. A PRB admin has no helpdesk, so the task has its own small
// finder. Each route needs the permission candidate.contact_change for all drives. The search text
// is only in the POST body (never in a URL, a log line or the audit log).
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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '../../staff/access.decorators.js';
import { callOf, noHead, noQuery } from './contact-call.js';
import {
  ContactFinderService,
  parseFindBody,
  type ContactCandidate,
  type FindAnswer,
} from './finder.service.js';

@Controller('admin/v1/contact-requests')
export class ContactFinderController {
  constructor(@Inject(ContactFinderService) private readonly finder: ContactFinderService) {}

  @RequirePermission('candidate.contact_change', { kind: 'all' })
  @Post('find')
  @HttpCode(200)
  find(@Body() body: unknown, @Req() req: Request): Promise<FindAnswer> {
    noQuery(req);
    const input = parseFindBody(body);
    if (input === null) throw new BadRequestException();
    return this.finder.find(callOf(req), input);
  }

  @RequirePermission('candidate.contact_change', { kind: 'all' })
  @Get('candidates/:candidateId')
  candidate(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Req() req: Request,
  ): Promise<ContactCandidate> {
    noHead(req);
    noQuery(req);
    return this.finder.candidate(callOf(req), candidateId.toLowerCase());
  }
}
