// The port to the submitted applications of a drive for the re-check of a corrigendum (R1-29,
// R1-92). The publish module always has the port to the drive databases (drive-applications.ts), so
// no app can run with a port that has no application. A test or the console e2e harness gives
// another port with applicationSourceModule (CreateAppOptions.modules); the subpath
// `api/application-source` exports this file for the harness.
import { Global, Module, type Type } from '@nestjs/common';
import type { ApplicationSource } from '@prb/drive-config/publish';

export const APPLICATION_SOURCE = Symbol('APPLICATION_SOURCE');

// A global module that gives a test port to the service of the configuration publish. It is a class
// (not a DynamicModule), because CreateAppOptions.modules takes classes.
export function applicationSourceModule(source: ApplicationSource): Type {
  @Global()
  @Module({
    providers: [{ provide: APPLICATION_SOURCE, useValue: source }],
    exports: [APPLICATION_SOURCE],
  })
  class ApplicationSourceModule {}
  return ApplicationSourceModule;
}
