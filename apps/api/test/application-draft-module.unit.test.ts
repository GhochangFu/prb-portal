// The exports of the draft module (R1-14, R1-15, R1-85): only the draft service and the edit
// service. The drive connections stay in the module; the files of the draft and of the edit window
// get the drive database through the services.
import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { ApplicationDraftModule } from '../src/application/application-draft.module.js';
import { ApplicationDraftService } from '../src/application/application-draft.service.js';
import { ApplicationEditService } from '../src/application/application-edit.service.js';

describe('ApplicationDraftModule', () => {
  it('gate E2: exports the 2 services only, not DRIVE_CONNECTIONS', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, ApplicationDraftModule)).toEqual([
      ApplicationDraftService,
      ApplicationEditService,
    ]);
  });
});
