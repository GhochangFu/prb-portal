import type { Type } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import { AdminMetaModule, CandidateMetaModule } from './meta/meta.controller.js';
import { OtpModule } from './otp/otp.module.js';

// The modules of each deployment group (design §5.1). A later item registers its module in the
// group that serves it. A module that is not in the list of a group has no route in that group.
export const GROUP_MODULES: Record<ApiGroup, Type[]> = {
  candidate: [CandidateMetaModule, OtpModule],
  admin: [AdminMetaModule],
};
