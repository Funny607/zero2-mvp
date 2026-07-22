import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  CreateFieldOverrideDto,
  SetSubjectHiddenDto,
  SubjectListQueryDto,
  UpdateManualFieldsDto,
} from '../common/dto/subject.dto';
import { SubjectsService } from './subjects.service';

@ApiTags('subjects')
@ApiBearerAuth()
@RequirePermissions(Permission.SUBJECT_READ)
@Controller({ path: 'subjects', version: API_VERSIONS })
export class SubjectsController {
  constructor(private readonly subjectsService: SubjectsService) {}

  @Get()
  list(@Query() query: SubjectListQueryDto) {
    return this.subjectsService.list(query);
  }

  @Get(':id')
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.subjectsService.detail(id);
  }

  @Get(':id/stages/:stageKey')
  stageProjection(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('stageKey') stageKey: string,
  ) {
    return this.subjectsService.stageProjection(id, stageKey);
  }

  @RequirePermissions(Permission.SUBJECT_WRITE)
  @Patch(':id/manual-fields')
  updateManual(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateManualFieldsDto,
    @Req() req: any,
  ) {
    return this.subjectsService.updateManualFields(id, body, req.user);
  }

  @RequirePermissions(Permission.SUBJECT_WRITE)
  @Post(':id/field-overrides')
  override(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CreateFieldOverrideDto,
    @Req() req: any,
  ) {
    return this.subjectsService.createOverride(id, body, req.user);
  }

  @RequirePermissions(Permission.SUBJECT_WRITE)
  @Patch(':id/hidden')
  hidden(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SetSubjectHiddenDto,
    @Req() req: any,
  ) {
    return this.subjectsService.setHidden(id, body, req.user);
  }

  @Get(':id/audit')
  @Header('Cache-Control', 'no-store')
  audit(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.subjectsService.audit(id);
  }
}
