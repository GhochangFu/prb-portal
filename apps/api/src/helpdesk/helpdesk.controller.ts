// The helpdesk routes of the admin group (R1-25, design §11.2 item 4). The search needs a staff
// session; the service keeps only the drives that helpdesk.search allows. The search text is only
// in the POST body (never in a URL, a log line or the audit log): the body is the raw text of
// helpdeskSearchBody, with no DTO class and no @Body() (planner decision P4). A query parameter
// gives 400. The detail carries only the candidate ID in the path (planner decision P5).
import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { StaffSession } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { CANDIDATE_ID_PATTERN } from './files-read.js';
import {
  HelpdeskService,
  type CandidateDetail,
  type HelpdeskCall,
  type SearchAnswer,
} from './helpdesk.service.js';
import { HELPDESK_BODY_MAX_BYTES, parseSearchBody } from './search-input.js';

// As callOf of dashboard.controller.ts (not exported there).
function callOf(req: Request): HelpdeskCall {
  const staff = staffOf(req);
  return {
    actor: staff.account,
    grants: staff.grants,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

// The browser names no column, no sort and no limit.
function noQuery(req: Request): void {
  if (Object.keys(req.query).length > 0) throw new BadRequestException();
}

@Controller('admin/v1/helpdesk')
export class HelpdeskController {
  constructor(@Inject(HelpdeskService) private readonly helpdesk: HelpdeskService) {}

  @StaffSession()
  @Post('search')
  @HttpCode(200)
  search(@Req() req: RawBodyRequest<Request>): Promise<SearchAnswer> {
    noQuery(req);
    const raw = req.rawBody;
    if (raw !== undefined && raw.length > HELPDESK_BODY_MAX_BYTES) {
      throw new PayloadTooLargeException();
    }
    const input = parseSearchBody(raw);
    if (input === null) throw new BadRequestException();
    return this.helpdesk.search(callOf(req), input);
  }

  @StaffSession()
  @Get('candidates/:candidateId')
  candidate(
    @Param('candidateId') candidateId: string,
    @Req() req: Request,
  ): Promise<CandidateDetail> {
    noQuery(req);
    if (!CANDIDATE_ID_PATTERN.test(candidateId)) throw new BadRequestException();
    return this.helpdesk.candidate(callOf(req), candidateId.toLowerCase());
  }
}
