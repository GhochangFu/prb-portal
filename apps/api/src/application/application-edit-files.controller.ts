// The upload of a document in the edit window (R1-85). The routes need a session: LoginGuard
// checks the session cookie, and the Origin for each change. The account ID comes only from the
// session; no route has an account ID or an object key. The other methods give 404 after the guard.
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
} from '@nestjs/common';
import type { Request } from 'express';
import { ApplicationEditFilesService } from './application-edit-files.service.js';
import type { EditView } from './application-edit.service.js';
import type { UploadLink } from './file-upload.js';

@Controller('candidate/v1/drives/:driveCode/application/edit/files')
export class ApplicationEditFilesController {
  constructor(
    @Inject(ApplicationEditFilesService) private readonly files: ApplicationEditFilesService,
  ) {}

  // The upload link: 201 with the link. The body limit is that of the group (the changes).
  @Post()
  @HttpCode(201)
  issue(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Body() body: unknown,
  ): Promise<UploadLink> {
    return this.files.issueLink(req, driveCode, body);
  }

  // The confirm after the upload: 200 with the edit view.
  @Post(':uploadId/confirm')
  @HttpCode(200)
  confirm(
    @Req() req: Request,
    @Param('driveCode') driveCode: string,
    @Param('uploadId') uploadId: string,
    @Body() body: unknown,
  ): Promise<EditView> {
    return this.files.confirm(req, driveCode, uploadId, body);
  }

  @Get()
  readFiles(): never {
    throw new NotFoundException();
  }

  @Put()
  putFiles(): never {
    throw new NotFoundException();
  }

  @Patch()
  patchFiles(): never {
    throw new NotFoundException();
  }

  @Delete()
  deleteFiles(): never {
    throw new NotFoundException();
  }

  @Get(':uploadId/confirm')
  readConfirm(): never {
    throw new NotFoundException();
  }

  @Put(':uploadId/confirm')
  putConfirm(): never {
    throw new NotFoundException();
  }

  @Patch(':uploadId/confirm')
  patchConfirm(): never {
    throw new NotFoundException();
  }

  @Delete(':uploadId/confirm')
  deleteConfirm(): never {
    throw new NotFoundException();
  }
}
