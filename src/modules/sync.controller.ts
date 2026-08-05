import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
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

  @Post('runs')
  @RequirePermissions(Permission.SYNC_TRIGGER)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Queue an incremental or reprocess sync run' })
  trigger(@Req() request: any, @Body() body: TriggerClinicalOneSyncDto) {
    return this.syncService.trigger(request.user, body);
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
