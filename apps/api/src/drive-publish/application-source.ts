// The port to the applications of a drive for the re-check of a corrigendum (R1-29, lead point 4,
// planner decision P7). The applications are in the drive databases; the item that writes them
// (R1-14) gives the port. Until then, the API has the port with no application. A test or the
// console e2e harness gives another port with applicationSourceModule (CreateAppOptions.modules);
// the subpath `api/application-source` exports this file for the harness.
import { Global, Module, type Type } from '@nestjs/common';
import type { ApplicationSource } from '@prb/drive-config/publish';

export const APPLICATION_SOURCE = Symbol('APPLICATION_SOURCE');

// The port until R1-14: each drive has no application.
export const NO_APPLICATIONS: ApplicationSource = { page: () => Promise.resolve([]) };

// A global module that gives the port to the service of the configuration publish. It is a class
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
