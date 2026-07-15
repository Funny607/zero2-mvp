import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OverallStatus, SourceType, TrafficLight, UserRoleName, ValueType } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { makeTypedValue, parseDateValue, readTypedValue } from '../common/utils/value.util';
import { RequestUser } from '../common/types/request-user.type';

function intQuery(value: any, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function isoOrNull(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

@Injectable()
export class SubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureField(key: string, label: string, sourceType: SourceType, valueType: ValueType, manual = false) {
    return this.prisma.monitoringField.upsert({
      where: { key },
      update: { label, sourceType, valueType, isManuallyEditable: manual },
      create: { key, label, sourceType, valueType, isManuallyEditable: manual },
    });
  }

  mapSubject(subject: any) {
    return {
      id: subject.id,
      subjectNumber: subject.subjectNumber,
      c1SubjectId: subject.c1SubjectId,
      screeningNumber: subject.screeningNumber,
      site: subject.site?.code ?? subject.site?.name ?? null,
      siteName: subject.site?.name ?? null,
      registrationDate: isoOrNull(subject.registrationDate),
      overallStatus: subject.overallStatus,
      trafficLight: subject.trafficLight,
      missingCount: subject.missingCount,
      pendingCount: subject.pendingCount,
      completeCount: subject.completeCount,
      overdueCount: subject.overdueCount,
      isHidden: subject.isHidden,
      updatedAt: isoOrNull(subject.updatedAt),
    };
  }

  async list(query: any) {
    const page = intQuery(query.page, 1, 1, 100000);
    const pageSize = intQuery(query.pageSize, 25, 1, 100);
    const search = typeof query.search === 'string' ? query.search.slice(0, 200) : undefined;
    const showHidden = String(query.showHidden).toLowerCase() === 'true';

    const where: any = {};
    if (!showHidden) where.isHidden = false;
    if (search) {
      where.OR = [
        { subjectNumber: { contains: search, mode: 'insensitive' } },
        { screeningNumber: { contains: search, mode: 'insensitive' } },
        { site: { is: { code: { contains: search, mode: 'insensitive' } } } },
        { site: { is: { name: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.subject.count({ where }),
      this.prisma.subject.findMany({
        where,
        include: { site: true },
        orderBy: { subjectNumber: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((s) => this.mapSubject(s)),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async getSubjectOrThrow(id: string) {
    const subject = await this.prisma.subject.findUnique({ where: { id }, include: { site: true } });
    if (!subject) throw new NotFoundException('Subject not found');
    return subject;
  }

  async detail(id: string) {
    const subject = await this.getSubjectOrThrow(id);
    const [monitoringValues, manualValues, overrides] = await Promise.all([
      this.prisma.monitoringValue.findMany({ where: { subjectId: id }, include: { field: true }, orderBy: { field: { displayOrder: 'asc' } } }),
      this.prisma.manualValue.findMany({ where: { subjectId: id }, include: { field: true } }),
      this.prisma.fieldOverride.findMany({ where: { subjectId: id, isActive: true }, include: { field: true } }),
    ]);

    const fields = [
      ...monitoringValues.map((v) => ({
        key: v.field.key,
        label: v.field.label,
        sourceType: v.field.sourceType,
        value: readTypedValue(v),
      })),
      ...manualValues.map((v) => ({
        key: v.field.key,
        label: v.field.label,
        sourceType: 'MANUAL',
        value: readTypedValue(v),
      })),
      ...overrides.map((v) => ({
        key: v.field.key,
        label: v.field.label,
        sourceType: 'OVERRIDE',
        value: readTypedValue(v),
        reason: v.reason,
      })),
    ];

    return {
      subject: this.mapSubject(subject),
      fields,
      monitoringValues: fields,
      manualFields: manualValues.map((v) => ({ key: v.field.key, value: readTypedValue(v), reason: v.reason })),
      overrides: overrides.map((v) => ({ key: v.field.key, value: readTypedValue(v), reason: v.reason })),
    };
  }

  async updateManualFields(id: string, body: any, user: RequestUser) {
    await this.getSubjectOrThrow(id);
    if (!Array.isArray(body?.fields)) throw new BadRequestException('fields must be an array');

    const before = await this.detail(id);
    const nscField = await this.ensureField('nsc', 'NSC Assignment', SourceType.MANUAL, ValueType.TEXT, true);

    for (const item of body.fields) {
      if (!item || item.key !== 'nsc') {
        throw new BadRequestException('Only NSC Assignment is dashboard-editable. Other C1-EDC fields are read-only and must be corrected in C1-EDC.');
      }
      const value = String(item.value ?? '');
      if (value.length > 10000) throw new BadRequestException('NSC Assignment value is too long');
      await this.prisma.manualValue.upsert({
        where: { subjectId_fieldId: { subjectId: id, fieldId: nscField.id } },
        update: { valueText: value, reason: body.reason ?? null, updatedById: user.id },
        create: { subjectId: id, fieldId: nscField.id, valueText: value, reason: body.reason ?? null, updatedById: user.id },
      });
    }

    const after = await this.detail(id);
    await this.prisma.auditLog.create({
      data: { actorUserId: user.id, subjectId: id, action: 'MANUAL_FIELD_UPDATE', entityType: 'ManualValue', beforeJson: before as any, afterJson: after as any, reason: body.reason ?? null },
    });
    return after;
  }

  async createOverride(id: string, body: any, user: RequestUser) {
    await this.getSubjectOrThrow(id);
    const fieldKey = body?.fieldKey;
    if (fieldKey !== 'central_review_due_date') {
      throw new BadRequestException('This field cannot be overridden in the dashboard. C1-EDC fields must be corrected in C1-EDC.');
    }
    const dueDate = parseDateValue(body?.value);
    const field = await this.ensureField('central_review_due_date', 'Central Review Due Date', SourceType.DERIVED, ValueType.DATE, false);
    const before = await this.detail(id);
    await this.prisma.fieldOverride.updateMany({ where: { subjectId: id, fieldId: field.id, isActive: true }, data: { isActive: false } });
    const override = await this.prisma.fieldOverride.create({
      data: { subjectId: id, fieldId: field.id, valueDate: dueDate, reason: String(body?.reason ?? 'Manual override'), updatedById: user.id },
    });
    await this.prisma.subject.update({ where: { id }, data: { overallStatus: OverallStatus.PENDING, trafficLight: TrafficLight.AMBER } });
    const after = await this.detail(id);
    await this.prisma.auditLog.create({
      data: { actorUserId: user.id, subjectId: id, action: 'FIELD_OVERRIDE_CREATE', entityType: 'FieldOverride', entityId: override.id, beforeJson: before as any, afterJson: after as any, reason: body?.reason ?? null },
    });
    return after;
  }

  async setHidden(id: string, body: any, user: RequestUser) {
    const subject = await this.getSubjectOrThrow(id);
    const isHidden = Boolean(body?.isHidden);
    const updated = await this.prisma.subject.update({ where: { id }, data: { isHidden, hiddenReason: body?.reason ?? null }, include: { site: true } });
    await this.prisma.auditLog.create({
      data: { actorUserId: user.id, subjectId: id, action: isHidden ? 'SUBJECT_HIDE' : 'SUBJECT_UNHIDE', entityType: 'Subject', entityId: id, beforeJson: this.mapSubject(subject) as any, afterJson: this.mapSubject(updated) as any, reason: body?.reason ?? null },
    });
    return this.mapSubject(updated);
  }

  async audit(id: string) {
    await this.getSubjectOrThrow(id);
    return this.prisma.auditLog.findMany({ where: { subjectId: id }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async upsertSubjectFromImport(row: any, userId: string, importBatchId?: string) {
    const subjectNumber = String(row.subjectNumber ?? row['Subject Number'] ?? '').trim();
    if (!subjectNumber) throw new BadRequestException('Missing subjectNumber / Subject Number');

    const siteText = String(row.site ?? row.Site ?? 'UNKNOWN').trim() || 'UNKNOWN';
    const siteCode = siteText.includes(' - ') ? siteText.split(' - ')[0].trim() : siteText;
    const site = await this.prisma.site.upsert({
      where: { code: siteCode },
      update: { name: siteText },
      create: { code: siteCode, name: siteText },
    });

    let registrationDate: Date | undefined;
    const regValue = row.registrationDate ?? row['Registration Date'];
    if (regValue !== undefined && String(regValue).trim() !== '') {
      registrationDate = parseDateValue(regValue);
    }

    const existing = await this.prisma.subject.findUnique({ where: { subjectNumber } });
    const subject = await this.prisma.subject.upsert({
      where: { subjectNumber },
      update: { siteId: site.id, registrationDate: registrationDate ?? undefined },
      create: { subjectNumber, siteId: site.id, registrationDate: registrationDate ?? null },
    });

    const rawEvent = await this.prisma.rawC1Event.create({
      data: {
        subjectId: subject.id,
        importBatchId,
        site: siteText,
        subjectNumber,
        visitTitle: row['Visit/Event Title'] ?? null,
        formTitle: row['Form Title'] ?? null,
        questionLabel: row['Question Label'] ?? null,
        typeOfChange: row['Type of Change'] ?? 'CREATED',
        valueText: row.Value ?? row.value ?? row['NCC Comments'] ?? null,
        eventDateTime: this.tryDate(row['Date & Time']),
        userName: row['User Name'] ?? null,
        rawJson: row,
      },
    });

    const comments = row['NCC Comments'] ?? row['NSC Comments'] ?? this.c1CommentValue(row);
    if (comments !== undefined && comments !== null && String(comments).trim() !== '') {
      const field = await this.ensureField('ncc_comments', 'NSC Comments from C1/EDC', SourceType.C1, ValueType.TEXT, false);
      await this.prisma.monitoringValue.upsert({
        where: { subjectId_fieldId: { subjectId: subject.id, fieldId: field.id } },
        update: { valueText: String(comments), sourceRawEventId: rawEvent.id, sourceUpdatedAt: new Date() },
        create: { subjectId: subject.id, fieldId: field.id, valueText: String(comments), sourceRawEventId: rawEvent.id, sourceUpdatedAt: new Date() },
      });
    }

    return { subject, inserted: !existing };
  }

  private c1CommentValue(row: any) {
    const label = String(row['Question Label'] ?? '').toLowerCase();
    if (label.includes('comment') || label.includes('note')) return row.Value;
    return undefined;
  }

  private tryDate(value: any) {
    if (!value) return null;
    const d = new Date(String(value));
    return Number.isNaN(d.getTime()) ? null : d;
  }
}
