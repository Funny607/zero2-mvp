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
  DeactivateFieldOverrideDto,
  FieldOverrideHistoryQueryDto,
  SetSubjectHiddenDto,
  SubjectHistoryQueryDto,
  SubjectListQueryDto,
  UpdateManualFieldsDto,
} from '../common/dto/subject.dto';
import { SubjectsService } from './subjects.service';
import { buildStage1Contract } from './stage1-contract';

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

  @Get('stage-definitions/stage1')
  stage1Definition() {
    return buildStage1Contract();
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

  @RequirePermissions(Permission.SUBJECT_HISTORY_READ)
  @Get(':id/field-overrides')
  @Header('Cache-Control', 'no-store')
  overrideHistory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: FieldOverrideHistoryQueryDto,
  ) {
    return this.subjectsService.listOverrideHistory(id, query);
  }

  @RequirePermissions(Permission.SUBJECT_WRITE)
  @Patch(':id/field-overrides/:overrideId/deactivate')
  deactivateOverride(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('overrideId', new ParseUUIDPipe()) overrideId: string,
    @Body() body: DeactivateFieldOverrideDto,
    @Req() req: any,
  ) {
    return this.subjectsService.deactivateOverride(id, overrideId, body, req.user);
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

  @RequirePermissions(Permission.SUBJECT_HISTORY_READ)
  @Get(':id/assignment-history')
  @Header('Cache-Control', 'no-store')
  assignmentHistory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: SubjectHistoryQueryDto,
  ) {
    return this.subjectsService.assignmentHistory(id, query);
  }

  @RequirePermissions(Permission.SUBJECT_HISTORY_READ)
  @Get(':id/history')
  @Header('Cache-Control', 'no-store')
  history(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: SubjectHistoryQueryDto,
  ) {
    return this.subjectsService.history(id, query);
  }

  @RequirePermissions(Permission.SUBJECT_HISTORY_READ)
  @Get(':id/audit')
  @Header('Cache-Control', 'no-store')
  audit(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.subjectsService.audit(id);
  }
}
