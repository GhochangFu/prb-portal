// The message page of the staff (R1-114, owner decision D2 of 2026-12-23): the search of the saved
// messages. It needs the permission message.search for all drives. The search text is only in the
// POST body (never in a URL, a log line or the audit log).
import { BadRequestException, Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { callOf, noQuery } from '../contact-request/admin/contact-call.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { MessagesService, parseMessageSearch, type MessageAnswer } from './messages.service.js';

@Controller('admin/v1/messages')
export class MessagesController {
  constructor(@Inject(MessagesService) private readonly messages: MessagesService) {}

  @RequirePermission('message.search', { kind: 'all' })
  @Post('search')
  @HttpCode(200)
  search(@Body() body: unknown, @Req() req: Request): Promise<MessageAnswer> {
    noQuery(req);
    const input = parseMessageSearch(body);
    if (input === null) throw new BadRequestException();
    return this.messages.search(callOf(req), input);
  }
}
