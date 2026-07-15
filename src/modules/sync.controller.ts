import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { UserRoleName } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { SyncService } from './sync.service';

@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Roles(UserRoleName.ADMIN, UserRoleName.NCC_MONITOR)
  @Post('refresh')
  refresh(@Req() req: any, @Body() body: any) {
    return this.syncService.refresh(req.user, body);
  }

  @Get('jobs')
  jobs() {
    return this.syncService.jobs();
  }

  @Get('logs')
  logs() {
    return this.syncService.logs();
  }
}
