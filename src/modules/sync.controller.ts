import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { SyncRefreshDto } from '../common/dto/sync.dto';
import { SyncService } from './sync.service';

@ApiTags('sync')
@ApiBearerAuth()
@Controller({ path: 'sync', version: API_VERSIONS })
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @RequirePermissions(Permission.SYNC_MANAGE)
  @Post('refresh')
  refresh(@Req() req: any, @Body() body: SyncRefreshDto) {
    return this.syncService.refresh(req.user, body);
  }

  @Get('jobs')
  @RequirePermissions(Permission.SYNC_MANAGE)
  jobs() {
    return this.syncService.jobs();
  }

  @Get('logs')
  @RequirePermissions(Permission.SYNC_MANAGE)
  logs() {
    return this.syncService.logs();
  }
}
