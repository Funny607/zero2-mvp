import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { SubjectListQueryDto } from '../common/dto/subject.dto';
import { SubjectsService } from './subjects.service';

export function csvEscape(value: any): string {
  let text = value === undefined || value === null ? '' : String(value);
  // Quoting alone does not stop spreadsheet applications from evaluating a
  // user-controlled comment as a formula. Prefix risky cells with an
  // apostrophe, which Excel treats as literal text.
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

@ApiTags('exports')
@ApiBearerAuth()
@RequirePermissions(Permission.EXPORT_READ)
@Controller({ path: 'export', version: API_VERSIONS })
export class ExportController {
  constructor(private readonly subjectsService: SubjectsService) {}

  @Get('subjects')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="zero2-subjects.csv"')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async subjects(@Query() query: SubjectListQueryDto) {
    const rows = await this.subjectsService.listForExport(query);
    const headers = [
      'registrationDate',
      'zeroId',
      'nscAssignment',
      'site',
      'registrationMonitoringStatus',
      'mainConsentType',
      'mainConsentMonitoringStatus',
      'mainConsentDelegated',
      'germlineConsentType',
      'germlineConsentMonitoringStatus',
      'germlineConsentDelegated',
      'currentOncologistRecorded',
      'oncologistEmailRecorded',
      'patientStateRecorded',
      'patientPostcodeRecorded',
      'patientEventsMonitoringStatus',
      'cohortAtRegistration',
      'cohortAtRegistrationVerificationStatus',
      'postRegistrationCohortStatus',
      'confirmedCohort',
      'confirmedCohortVerificationStatus',
      'centralReviewCohort',
      'tumourCollectionDate',
      'tumourLinkVerificationStatus',
      'germlineCollectionDate',
      'germlineLinkVerificationStatus',
      'finalSampleReceivedDate',
      'sampleComments',
      'essentialDocumentsStatus',
      'gpsMonitoringStatus',
      'diagnosisVisitVisible',
      'nccComments',
      'centralReviewDueDate',
      'centralReviewStatus',
      'overallStatus',
      'trafficLight',
      'missingCount',
      'pendingCount',
      'completeCount',
      'overdueCount',
      'isHidden',
      'statusCalculatedAt',
      'lastSyncedAt',
      'updatedAt',
    ];
    const lines = [headers.join(',')];
    for (const row of rows) {
      lines.push(headers.map((h) => csvEscape((row as any)[h])).join(','));
    }
    // A UTF-8 BOM keeps names and comments readable when opened in Excel.
    return `\uFEFF${lines.join('\r\n')}`;
  }
}
