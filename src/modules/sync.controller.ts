import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  ClinicalOneSyncRunQueryDto,
  TriggerClinicalOneSyncDto,
  UpdateClinicalOneMappingDto,
  UpdateClinicalOneScheduleDto,
} from '../common/dto/sync.dto';
import { SyncService } from './sync.service';

@ApiTags('clinical-one-sync')
@ApiBearerAuth()
@Controller({ path: 'sync/clinical-one', version: API_VERSIONS })
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('status')
  @RequirePermissions(Permission.SYNC_READ)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read the sanitized Clinical One sync state' })
  status() {
    return this.syncService.status();
  }

  @Get('runs')
  @RequirePermissions(Permission.SYNC_READ)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List durable Clinical One sync runs' })
  runs(@Query() query: ClinicalOneSyncRunQueryDto) {
    return this.syncService.runs(query);
  }

  @Get('runs/:id')
  @RequirePermissions(Permission.SYNC_READ)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read one sync run, attempts, and safe errors' })
  run(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.syncService.run(id);
  }

  @Post('runs')
  @RequirePermissions(Permission.SYNC_TRIGGER)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Queue a full, incremental, or reprocess sync run' })
  trigger(@Req() request: any, @Body() body: TriggerClinicalOneSyncDto) {
    return this.syncService.trigger(request.user, body);
  }

  @Post('runs/:id/retry')
  @RequirePermissions(Permission.SYNC_TRIGGER)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Retry a failed Clinical One sync run' })
  retry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: any,
  ) {
    return this.syncService.retry(request.user, id);
  }

  @Post('runs/:id/reprocess')
  @RequirePermissions(Permission.SYNC_TRIGGER)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Reprocess the exact window of a prior sync run' })
  reprocess(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: any,
  ) {
    return this.syncService.reprocess(request.user, id);
  }

  @Get('mappings')
  @RequirePermissions(Permission.SYNC_READ)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List immutable Clinical One mapping versions' })
  mappings() {
    return this.syncService.mappings();
  }

  @Get('mappings/:mappingVersion')
  @RequirePermissions(Permission.SYNC_READ)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read safe Clinical One mapping metadata' })
  mapping(@Param('mappingVersion') mappingVersion: string) {
    return this.syncService.mapping(mappingVersion);
  }

  @Patch('mapping')
  @RequirePermissions(Permission.SYNC_MANAGE)
  @ApiOperation({ summary: 'Select a registered Clinical One mapping version' })
  updateMapping(
    @Req() request: any,
    @Body() body: UpdateClinicalOneMappingDto,
  ) {
    return this.syncService.updateMapping(request.user, body);
  }

  @Patch('schedule')
  @RequirePermissions(Permission.SYNC_MANAGE)
  @ApiOperation({ summary: 'Configure the durable automatic sync schedule' })
  updateSchedule(
    @Req() request: any,
    @Body() body: UpdateClinicalOneScheduleDto,
  ) {
    return this.syncService.updateSchedule(request.user, body);
  }
}
