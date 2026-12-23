// The contact change requests in the candidate group (R1-105): the public step with the 2 codes,
// and the read and the refuse of the own request with a session.
// The runtime comes from AccountCoreModule (global). The paired code service and the limit of the
// address are providers of this module, on the Redis, the settings and the clock of the runtime
// (planner decision P2).
import { Module } from '@nestjs/common';
import { createPairedCodeService, type PairedCodeService } from '@prb/notify';
import type { AccountRuntime } from '../../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../../account/tokens.js';
import { ContactRequestAccountController } from './account.controller.js';
import { ContactRequestAccountService } from './account.service.js';
import { createAddressLimit, type AddressLimit } from './address-limit.store.js';
import { ContactRequestPublicController } from './public.controller.js';
import { ContactRequestPublicService } from './public.service.js';
import { CONTACT_ADDRESS_LIMIT, CONTACT_PAIR_CODES } from './tokens.js';

@Module({
  controllers: [ContactRequestPublicController, ContactRequestAccountController],
  providers: [
    {
      provide: CONTACT_PAIR_CODES,
      useFactory: ({ redis, config, now }: AccountRuntime): PairedCodeService =>
        createPairedCodeService({ redis, config: config.otp, now }),
      inject: [ACCOUNT_RUNTIME],
    },
    {
      provide: CONTACT_ADDRESS_LIMIT,
      useFactory: ({ redis, config, now }: AccountRuntime): AddressLimit =>
        createAddressLimit({ redis, hmacKey: config.otp.otpHmacKey, now }),
      inject: [ACCOUNT_RUNTIME],
    },
    ContactRequestPublicService,
    ContactRequestAccountService,
  ],
})
export class ContactRequestModule {}
