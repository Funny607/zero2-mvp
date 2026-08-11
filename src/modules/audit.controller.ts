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
import { EntityLogService } from '../observability/entity-log.service';

@ApiTags('audit')
@ApiBearerAuth()
@RequirePermissions(Permission.AUDIT_READ)
@Controller({ path: 'audit', version: API_VERSIONS })
export class AuditController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entityLogs: EntityLogService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Query() query: AuditQueryDto) {
    const entries = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: query.take,
      include: {
        actorUser: { select: { email: true, name: true } },
        subject: { select: { subjectNumber: true } },
      },
    });
    return entries.map((entry) => ({
      ...auditSummary(entry),
      actorEmail: entry.actorUser?.email ?? null,
      actorName: entry.actorUser?.name ?? null,
      subjectNumber: entry.subject?.subjectNumber ?? null,
    }));
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.entityLogs.auditDetail(id);
  }

  @Get(':id/logs')
  @Header('Cache-Control', 'no-store')
  logFolder(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.entityLogs.auditFolder(id);
  }

  @Get(':id/logs/:fileName')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Content-Disposition', 'inline')
  logFile(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('fileName') fileName: string,
  ) {
    return this.entityLogs.auditLog(id, fileName);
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
