// The contact change request of the account of the session (R1-105, design 7): the open request, and
// "This was not me". LoginGuard checks the session cookie and the Origin of the portal. The routes
// take no ID and no other value: the request is the open request of the account of the session.
import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ContactRequestAccountService, type OwnRequest } from './account.service.js';

// The body of the refuse: no field. The ValidationPipe refuses a body with a key (400).
export class RefuseContactRequestDto {}

@Controller('candidate/v1/account/contact-request')
export class ContactRequestAccountController {
  constructor(
    @Inject(ContactRequestAccountService) private readonly requests: ContactRequestAccountService,
  ) {}

  @Get()
  read(@Req() req: Request): Promise<OwnRequest> {
    return this.requests.read(req);
  }

  // The session stays: the refuse sets no cookie.
  @Post('refuse')
  @HttpCode(204)
  refuse(@Body() _body: RefuseContactRequestDto, @Req() req: Request): Promise<void> {
    return this.requests.refuse(req);
  }
}
