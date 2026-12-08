// The masters read routes (R1-12, planner decisions P13 and P14). They need a session: LoginGuard
// checks the session cookie (a GET does not need the Origin). Each list has only the active rows
// whose parents are active, sorted by the English name. A code that does not have the form of a
// master code (isMasterCode) gives 400. A parent that is not there or is not active gives 404.
// There is no cache: each request reads the database.
import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Req,
} from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { LOGGER, requestIdOf } from '@prb/http';
import {
  isMasterCode,
  listDistricts,
  listPoliceStations,
  listSubdivisions,
  type MasterItem,
} from '@prb/profile';
import type { Request } from 'express';
import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';

@Controller('candidate/v1/masters')
export class MastersController {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Get('districts')
  districts(@Req() req: Request): Promise<MasterItem[]> {
    return this.read(req, listDistricts);
  }

  @Get('districts/:code/subdivisions')
  subdivisions(@Param('code') code: string, @Req() req: Request): Promise<MasterItem[]> {
    return this.children(req, code, listSubdivisions);
  }

  @Get('subdivisions/:code/police-stations')
  policeStations(@Param('code') code: string, @Req() req: Request): Promise<MasterItem[]> {
    return this.children(req, code, listPoliceStations);
  }

  // The children of a parent code. undefined from the store: no active parent (404).
  private async children(
    req: Request,
    code: string,
    list: (db: Kysely<unknown>, code: string) => Promise<MasterItem[] | undefined>,
  ): Promise<MasterItem[]> {
    if (!isMasterCode(code)) throw new BadRequestException();
    const items = await this.read(req, (db) => list(db, code));
    if (items === undefined) throw new NotFoundException();
    return items;
  }

  // A database error gives 1 log line (the name and the code of the error) and 500: a database
  // message can hold a value.
  private async read<T>(req: Request, fn: (db: Kysely<unknown>) => Promise<T>): Promise<T> {
    try {
      return await fn(this.runtime.db);
    } catch (error) {
      this.logger.error(
        { event: 'profile_read_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'profile read failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
