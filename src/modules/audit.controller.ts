import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditQueryDto } from '../common/dto/audit-query.dto';
import { PrismaService } from '../prisma.service';

@ApiTags('audit')
@ApiBearerAuth()
@RequirePermissions(Permission.AUDIT_READ)
@Controller({ path: 'audit', version: API_VERSIONS })
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Query() query: AuditQueryDto) {
    return this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: query.take,
    });
  }
}
