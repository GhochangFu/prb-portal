import type { Type } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import { ApplicationDraftModule } from './application/application-draft.module.js';
import { ApplicationFilesModule } from './application/application-files.module.js';
import { ApplicationDraftPdfModule } from './application/application-draft-pdf.module.js';
import { ApplicationPdfModule } from './application/application-pdf.module.js';
import { ApplicationsModule } from './applications/applications.module.js';
import { ContactChangeModule } from './account/contact-change/contact-change.module.js';
import { PasswordResetModule } from './account/password-reset/password-reset.module.js';
import { PasswordModule } from './account/password/password.module.js';
import { RegistrationModule } from './account/registration/registration.module.js';
import { AuditViewModule } from './audit-view/audit-view.module.js';
import { CandidateLockModule } from './candidate-lock/candidate-lock.module.js';
import { ContactRequestAdminModule } from './contact-request/admin/contact-request-admin.module.js';
import { ContactRequestModule } from './contact-request/candidate/contact-request.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { DriveDraftModule } from './drive-draft/drive-draft.module.js';
import { DrivePublishModule } from './drive-publish/drive-publish.module.js';
import { DriveListModule } from './drives/drive-list.module.js';
import { PublicDrivesModule } from './drives/public-drives.module.js';
import { DuplicateModule } from './duplicate/duplicate.module.js';
import { HoldModule } from './hold/hold.module.js';
import { MasterDataModule } from './master-data/master-data.module.js';
import { MastersModule } from './masters/masters.module.js';
import { MessagesModule } from './messages/messages.module.js';
import { AdminMetaModule, CandidateMetaModule } from './meta/meta.controller.js';
import { OfficialPdfModule } from './official-pdf/official-pdf.module.js';
import { ProfileModule } from './profile/profile.module.js';

// The modules of each deployment group (design §5.1). A later item registers its module in the
// group that serves it. A module that is not in the list of a group has no route in that group.
// The candidate group also gets AccountCoreModule from createApp (it needs the settings). The admin
// group also gets StaffCoreModule and HelpdeskModule (R1-25: the Aadhaar key ring) from
// groupCoreModules of app.factory.ts, for the same reason.
export const GROUP_MODULES: Record<ApiGroup, Type[]> = {
  candidate: [
    CandidateMetaModule,
    RegistrationModule,
    PasswordResetModule,
    PasswordModule,
    ContactChangeModule,
    ContactRequestModule,
    MastersModule,
    ProfileModule,
    DriveListModule,
    PublicDrivesModule,
    ApplicationDraftModule,
    ApplicationFilesModule,
    ApplicationDraftPdfModule,
    ApplicationPdfModule,
    ApplicationsModule,
  ],
  admin: [
    AdminMetaModule,
    DuplicateModule,
    DashboardModule,
    DrivePublishModule,
    DriveDraftModule,
    AuditViewModule,
    HoldModule,
    ContactRequestAdminModule,
    CandidateLockModule,
    MasterDataModule,
    MessagesModule,
    OfficialPdfModule,
  ],
};
