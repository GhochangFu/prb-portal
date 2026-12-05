import { Controller, Get, Module } from '@nestjs/common';
import { Public } from '../common/public.decorator.js';

@Controller('candidate/v1/meta')
export class CandidateMetaController {
  @Public()
  @Get()
  meta(): { group: 'candidate' } {
    return { group: 'candidate' };
  }
}

@Controller('admin/v1/meta')
export class AdminMetaController {
  @Public()
  @Get()
  meta(): { group: 'admin' } {
    return { group: 'admin' };
  }
}

@Module({ controllers: [CandidateMetaController] })
export class CandidateMetaModule {}

@Module({ controllers: [AdminMetaController] })
export class AdminMetaModule {}
