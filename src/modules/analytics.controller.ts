import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma.service';

@ApiTags('analytics')
@ApiBearerAuth()
@RequirePermissions(Permission.SUBJECT_READ)
@Controller({ path: 'analytics', version: API_VERSIONS })
export class AnalyticsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  async summary() {
    const total = await this.prisma.subject.count({ where: { isHidden: false } });
    const statuses = await this.prisma.subject.groupBy({
      by: ['overallStatus'],
      where: { isHidden: false },
      _count: { overallStatus: true },
    });
    const trafficLights = await this.prisma.subject.groupBy({
      by: ['trafficLight'],
      where: { isHidden: false },
      _count: { trafficLight: true },
    });
    return { total, statuses, trafficLights };
  }

  @Get('by-site')
  async bySite() {
    const subjects = await this.prisma.subject.findMany({ where: { isHidden: false }, include: { site: true } });
    const map = new Map<string, number>();
    for (const s of subjects) {
      const key = s.site?.code ?? 'UNKNOWN';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([site, count]) => ({ site, count }));
  }

  @Get('by-status')
  async byStatus() {
    return this.prisma.subject.groupBy({ by: ['overallStatus'], where: { isHidden: false }, _count: { overallStatus: true } });
  }
}
