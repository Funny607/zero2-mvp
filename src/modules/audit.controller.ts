import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditQueryDto } from '../common/dto/audit-query.dto';
import { PrismaService } from '../prisma.service';
import { auditSummary } from '../common/utils/sensitive-record.util';

@ApiTags('audit')
@ApiBearerAuth()
@RequirePermissions(Permission.AUDIT_READ)
@Controller({ path: 'audit', version: API_VERSIONS })
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Query() query: AuditQueryDto) {
    const entries = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: query.take,
    });
    return entries.map(auditSummary);
  }

  @Get(':id/sensitive-details')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async sensitiveDetails(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: any,
  ) {
    const entry = await this.prisma.auditLog.findUnique({ where: { id } });
    if (!entry) throw new NotFoundException('Audit entry not found');

    await this.prisma.auditLog.create({
      data: {
        actorUserId: request.user.id,
        subjectId: entry.subjectId,
        action: 'AUDIT_SENSITIVE_DETAILS_VIEWED',
        entityType: 'AuditLog',
        entityId: entry.id,
        reason: 'Authorised user revealed redacted audit snapshots',
      },
    });

    return {
      id: entry.id,
      beforeJson: entry.beforeJson,
      afterJson: entry.afterJson,
    };
  }
}
