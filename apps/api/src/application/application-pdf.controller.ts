// The route of the download of the application PDF (R1-17 lead decision L7). It needs a session:
// LoginGuard checks the session cookie, and the Origin for each change. The route takes no
// application ID: a query text and a body are not read. The answer is 302 to a signed link.
import {
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApplicationPdfService } from './application-pdf.service.js';

@Controller('candidate/v1/drives/:driveCode/application')
export class ApplicationPdfController {
  constructor(@Inject(ApplicationPdfService) private readonly pdfs: ApplicationPdfService) {}

  // 302 to the signed link, with no body.
  @Get('pdf')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('driveCode') driveCode: string,
  ): Promise<void> {
    const { url } = await this.pdfs.link(req, driveCode);
    res.status(302).setHeader('Location', url).setHeader('Cache-Control', 'no-store').end();
  }

  @Post('pdf')
  postPdf(): never {
    throw new NotFoundException();
  }

  @Put('pdf')
  putPdf(): never {
    throw new NotFoundException();
  }

  @Patch('pdf')
  patchPdf(): never {
    throw new NotFoundException();
  }

  @Delete('pdf')
  deletePdf(): never {
    throw new NotFoundException();
  }
}
