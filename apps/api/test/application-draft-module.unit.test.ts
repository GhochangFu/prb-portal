// The exports of the draft module (R1-14, R1-15): only the service. The drive connections stay in
// the module; the files of the draft get the drive database through the service.
import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { ApplicationDraftModule } from '../src/application/application-draft.module.js';
import { ApplicationDraftService } from '../src/application/application-draft.service.js';

describe('ApplicationDraftModule', () => {
  it('gate E2: exports the service only, not DRIVE_CONNECTIONS', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, ApplicationDraftModule)).toEqual([
      ApplicationDraftService,
    ]);
  });
});
