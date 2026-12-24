// The core of the candidate accounts (R1-06): the runtime, the session check of LoginGuard, the
// login, and the session, account and bot-check routes. createApp adds it only to the candidate
// group. It is global: the feature modules of the group inject ACCOUNT_RUNTIME.
import { type DynamicModule, Module } from '@nestjs/common';
import { findAccountAccess } from '@prb/accounts';
import type { CandidateConfig } from '../config.js';
import { AccountController } from './account.controller.js';
import {
  openAccountRuntime,
  type AccountAppOptions,
  type AccountConnections,
  type AccountRuntime,
} from './account.runtime.js';
import { BotCheckController } from './bot-check.controller.js';
import { LoginService } from './session/login.service.js';
import { SessionController } from './session/session.controller.js';
import { ACCOUNT_RUNTIME, SESSION_CHECK, type SessionCheck } from './tokens.js';

@Module({})
export class AccountCoreModule {
  static forConfig(
    config: CandidateConfig,
    options: AccountAppOptions,
    connections: AccountConnections,
  ): DynamicModule {
    return {
      module: AccountCoreModule,
      global: true,
      controllers: [SessionController, AccountController, BotCheckController],
      providers: [
        // The runtime closes its pool and its Redis client in its onModuleDestroy.
        {
          provide: ACCOUNT_RUNTIME,
          useFactory: () => openAccountRuntime(config, connections, options),
        },
        {
          provide: SESSION_CHECK,
          useFactory: (runtime: AccountRuntime): SessionCheck => ({
            sessions: runtime.sessions,
            portalOrigin: config.portalOrigin,
            accessOf: (accountId) => findAccountAccess(runtime.db, accountId),
            async endAccess(accountId) {
              await runtime.sessions.endAll(accountId);
              await runtime.loginTrust.revokeAll(accountId);
            },
          }),
          inject: [ACCOUNT_RUNTIME],
        },
        LoginService,
      ],
      exports: [ACCOUNT_RUNTIME, SESSION_CHECK],
    };
  }
}
