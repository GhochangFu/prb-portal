// The staff lock of a candidate account (R1-116) in the admin group. STAFF_RUNTIME and LOGGER come
// from the global modules of the admin group.
import { Module } from '@nestjs/common';
import { CandidateLockController } from './candidate-lock.controller.js';
import { CandidateLockService } from './candidate-lock.service.js';

@Module({ controllers: [CandidateLockController], providers: [CandidateLockService] })
export class CandidateLockModule {}
