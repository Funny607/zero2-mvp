import {
  BadRequestException,
  Controller,
  Get,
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
import { ReportListQueryDto } from './reports.dto';
import { ReportsService } from './reports.service';

@ApiTags('stage2-reports')
@ApiBearerAuth()
@RequirePermissions(Permission.REPORT_READ)
@Controller({ path: 'subjects/:subjectId/reports', version: API_VERSIONS })
export class SubjectReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list(
    @Param('subjectId', new ParseUUIDPipe()) subjectId: string,
    @Query() query: ReportListQueryDto,
  ) {
    return this.reports.listForSubject(subjectId, query);
  }

  @RequirePermissions(Permission.REPORT_MANAGE)
  @Post('rebuild')
  rebuild(
    @Param('subjectId', new ParseUUIDPipe()) subjectId: string,
    @Req() request: any,
  ) {
    const body = request.body;
    const hasSubmittedBody =
      body !== undefined &&
      body !== null &&
      (typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).length > 0);
    if (hasSubmittedBody) {
      throw new BadRequestException(
        'Stage 2 rebuild does not accept report values; it uses stored Clinical One events',
      );
    }
    return this.reports.rebuildSubject(subjectId, request.user);
  }
}

@ApiTags('stage2-reports')
@ApiBearerAuth()
@RequirePermissions(Permission.REPORT_READ)
@Controller({ path: 'reports', version: API_VERSIONS })
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get(':reportId')
  detail(@Param('reportId', new ParseUUIDPipe()) reportId: string) {
    return this.reports.detail(reportId);
  }
}
