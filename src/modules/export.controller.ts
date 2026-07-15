import { Controller, Get, Header, Query } from '@nestjs/common';
import { SubjectsService } from './subjects.service';

function csvEscape(value: any): string {
  const text = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

@Controller('export')
export class ExportController {
  constructor(private readonly subjectsService: SubjectsService) {}

  @Get('subjects')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async subjects(@Query() query: any) {
    const result = await this.subjectsService.list({ ...query, page: 1, pageSize: 100 });
    const headers = ['subjectNumber', 'site', 'registrationDate', 'overallStatus', 'trafficLight', 'isHidden'];
    const lines = [headers.join(',')];
    for (const row of result.data) {
      lines.push(headers.map((h) => csvEscape((row as any)[h])).join(','));
    }
    return lines.join('\n');
  }
}
