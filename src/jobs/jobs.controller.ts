import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JobListQueryDto } from './job-query.dto';
import { JobQueueService } from './jobs.service';
import { EnqueueStatusRecalculationDto } from '../common/dto/status-recalculation.dto';
import { parseDateValue } from '../common/utils/value.util';
import { EntityLogService } from '../observability/entity-log.service';

@ApiTags('jobs')
@ApiBearerAuth()
@RequirePermissions(Permission.IMPORT_MANAGE)
@Controller({ path: 'jobs', version: API_VERSIONS })
export class JobsController {
  constructor(
    private readonly jobs: JobQueueService,
    private readonly entityLogs: EntityLogService,
  ) {}

  @Get()
  list(@Query() query: JobListQueryDto) {
    return this.jobs.list(query);
  }

  @Post('recalculate-status')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions(Permission.STATUS_MANAGE)
  recalculateStatus(
    @Body() body: EnqueueStatusRecalculationDto,
    @Req() request: any,
  ) {
    const asOf = body.asOf ? parseDateValue(body.asOf) : new Date();
    return this.jobs.enqueueStatusRecalculation({
      requestedBy: request.user,
      asOf,
      stageKey: body.stageKey,
    });
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    const [job, logFolder] = await Promise.all([
      this.jobs.get(id),
      this.entityLogs.jobFolder(id),
    ]);
    return { ...job, logFolder };
  }

  @Get(':id/logs')
  @Header('Cache-Control', 'no-store')
  logFolder(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.entityLogs.jobFolder(id);
  }

  @Get(':id/logs/:fileName')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Content-Disposition', 'inline')
  logFile(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('fileName') fileName: string,
  ) {
    return this.entityLogs.jobLog(id, fileName);
  }

  @Post(':id/retry')
  retry(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: any) {
    return this.jobs.retry(id, request.user);
  }
}
