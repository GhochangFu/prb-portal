// The routes of the application draft (R1-14 lead decision L5). They need a session: LoginGuard
// checks the session cookie, and the Origin for each change. The account ID comes only from the
// session; no route has a draft ID or an account ID.
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { DraftView } from '@prb/application';
import type { Request, Response } from 'express';
import { ApplicationDraftService } from './application-draft.service.js';
import { ApplicationEditService, type EditView } from './application-edit.service.js';
import { ApplicationSubmitService } from './application-submit.service.js';

@Controller('candidate/v1/drives/:driveCode/application')
export class ApplicationDraftController {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(ApplicationSubmitService) private readonly submits: ApplicationSubmitService,
    @Inject(ApplicationEditService) private readonly edits: ApplicationEditService,
  ) {}

  // 201 for a new draft, 200 when the draft exists.
  @Post()
  async start(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    const { created, view } = await this.drafts.start(req, driveCode, body);
    res.status(created ? 201 : 200);
    return view;
  }

  @Get()
  read(@Req() req: Request, @Param('driveCode') driveCode: string): Promise<DraftView> {
    return this.drafts.read(req, driveCode);
  }

  // The save of a section: 200 with the view.
  @Put('sections/:sectionId')
  save(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('sectionId') sectionId: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    return this.drafts.save(req, driveCode, sectionId, body);
  }

  // The final submit (R1-16): 200 with the submitted view, also for a repeated submit.
  @Post('submit')
  @HttpCode(200)
  submit(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    return this.submits.submit(req, driveCode, body);
  }

  @Get('submit')
  readSubmit(): never {
    throw new NotFoundException();
  }

  @Put('submit')
  putSubmit(): never {
    throw new NotFoundException();
  }

  @Patch('submit')
  patchSubmit(): never {
    throw new NotFoundException();
  }

  @Delete('submit')
  deleteSubmit(): never {
    throw new NotFoundException();
  }

  @Get('sections/:sectionId')
  readSection(): never {
    throw new NotFoundException();
  }

  @Post('sections/:sectionId')
  postSection(): never {
    throw new NotFoundException();
  }

  @Patch('sections/:sectionId')
  patchSection(): never {
    throw new NotFoundException();
  }

  @Delete('sections/:sectionId')
  deleteSection(): never {
    throw new NotFoundException();
  }

  // The save of an upload declaration (R1-60 lead decision L2): 200 with the view.
  @Put('declarations/:declarationId')
  saveDeclaration(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('declarationId') declarationId: string,
    @Body() body: unknown,
  ): Promise<DraftView> {
    return this.drafts.saveDeclaration(req, driveCode, declarationId, body);
  }

  @Get('declarations/:declarationId')
  readDeclaration(): never {
    throw new NotFoundException();
  }

  @Post('declarations/:declarationId')
  postDeclaration(): never {
    throw new NotFoundException();
  }

  @Patch('declarations/:declarationId')
  patchDeclaration(): never {
    throw new NotFoundException();
  }

  @Delete('declarations/:declarationId')
  deleteDeclaration(): never {
    throw new NotFoundException();
  }

  // The edit of a submitted application in the edit window (R1-22): the read, the save, the OTP
  // and its verify. The other methods of the 3 paths give 404 after the guard.
  @Get('edit')
  readEdit(@Req() req: Request, @Param('driveCode') driveCode: string): Promise<EditView> {
    return this.edits.view(req, driveCode);
  }

  @Post('edit')
  @HttpCode(200)
  saveEdit(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<EditView> {
    return this.edits.save(req, driveCode, body);
  }

  @Post('edit/otp')
  @HttpCode(202)
  requestEditOtp(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<{ expiresInSeconds: number; resendAfterSeconds: number }> {
    return this.edits.requestOtp(req, driveCode, body);
  }

  @Post('edit/otp/verify')
  @HttpCode(200)
  verifyEditOtp(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<{ verificationToken: string }> {
    return this.edits.verifyOtp(req, driveCode, body);
  }

  @Put('edit')
  putEdit(): never {
    throw new NotFoundException();
  }

  @Patch('edit')
  patchEdit(): never {
    throw new NotFoundException();
  }

  @Delete('edit')
  deleteEdit(): never {
    throw new NotFoundException();
  }

  @Get('edit/otp')
  readEditOtp(): never {
    throw new NotFoundException();
  }

  @Put('edit/otp')
  putEditOtp(): never {
    throw new NotFoundException();
  }

  @Patch('edit/otp')
  patchEditOtp(): never {
    throw new NotFoundException();
  }

  @Delete('edit/otp')
  deleteEditOtp(): never {
    throw new NotFoundException();
  }

  @Get('edit/otp/verify')
  readEditVerify(): never {
    throw new NotFoundException();
  }

  @Put('edit/otp/verify')
  putEditVerify(): never {
    throw new NotFoundException();
  }

  @Patch('edit/otp/verify')
  patchEditVerify(): never {
    throw new NotFoundException();
  }

  @Delete('edit/otp/verify')
  deleteEditVerify(): never {
    throw new NotFoundException();
  }

  // The other methods (R1-13 P9): NestJS runs no guard for a path with no route, so these
  // handlers let LoginGuard check the Origin and the session first. Then 404. No draft is ever
  // removed (owner decision: no withdraw).
  @Put()
  put(): never {
    throw new NotFoundException();
  }

  @Patch()
  patch(): never {
    throw new NotFoundException();
  }

  @Delete()
  delete(): never {
    throw new NotFoundException();
  }
}
