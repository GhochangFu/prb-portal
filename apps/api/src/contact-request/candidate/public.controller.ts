// The public routes of a contact change request (R1-105, design 7 and 16): the candidate lost the
// mobile number or the e-mail address, so there is no session. The candidate gives the
// registration number and the date of birth. LoginGuard checks the Origin of the portal, also for a
// public route, and JsonBodyGuard the content type. No answer shows if an account or a request
// exists (Review Focus 5).
import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/public.decorator.js';
import { ContactRequestCodesDto, ContactRequestCompleteDto } from './contact-request.dto.js';
import { JsonBodyGuard } from './json-body.guard.js';
import { ContactRequestPublicService, type CodesAccepted } from './public.service.js';

@Controller('candidate/v1/contact-request')
@UseGuards(JsonBodyGuard)
export class ContactRequestPublicController {
  constructor(
    @Inject(ContactRequestPublicService) private readonly requests: ContactRequestPublicService,
  ) {}

  @Public()
  @Post('codes')
  @HttpCode(202)
  codes(
    @Body() body: ContactRequestCodesDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CodesAccepted> {
    return this.requests.codes(body, req, res);
  }

  // No session starts here: the answer has no cookie. The candidate then logs in.
  @Public()
  @Post('complete')
  @HttpCode(204)
  complete(@Body() body: ContactRequestCompleteDto, @Req() req: Request): Promise<void> {
    return this.requests.complete(body, req);
  }
}
