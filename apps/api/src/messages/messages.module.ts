// The search of the saved messages (R1-114) in the admin group. STAFF_RUNTIME and LOGGER come from
// the global modules of the admin group.
import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';

@Module({ controllers: [MessagesController], providers: [MessagesService] })
export class MessagesModule {}
