import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SourceType, ValueType } from '@prisma/client';
import { SubjectHistoryQueryDto } from '../common/dto/subject.dto';
import { PrismaService } from '../prisma.service';
import {
  makeTypedValue,
  parseImportDateValue,
  readTypedValue,
} from '../common/utils/value.util';
import { RequestUser } from '../common/types/request-user.type';
import {
  computeSourceRowHash,
  extractNscAssignment,
  extractRegistrationDateValue,
  extractSiteIdentity,
  extractSubjectIdentity,
  makeJsonSafeRow,
  mapC1MonitoringFields,
} from './c1-import-mapping';
import { ParsedSubjectListQuery, parseSubjectListQuery } from './subject-query';
import {
  aggregateStage1Rows,
  aggregateStage1DomainStatuses,
  calculateStage1Status,
  Stage1MappedField,
  STAGE1_C1_FIELD_KEYS,
  STAGE1_FIELD_DEFINITIONS,
  stage1FieldSourceType,
} from './stage1-monitoring';
import { buildEffectiveFieldProjection } from '../projections/effective-field.projection';
import {
  persistStage1Projection,
  STAGE1_KEY,
  STAGE1_RULE_VERSION,
} from '../projections/stage1-projection.persistence';
import { auditSummary } from '../common/utils/sensitive-record.util';
import {
  CLINICAL_ONE_SENSITIVE_MAPPING_VERSION,
  CLINICAL_ONE_SENSITIVE_OBSERVATION_KEYS,
  CLINICAL_ONE_SENSITIVE_PROFILE_FIELDS,
} from '../clinical-one/clinical-one-sensitive-source-fields';

type DatabaseClient = PrismaService | Prisma.TransactionClient;

const SUBJECT_RELATIONS = {
  site: true,
  monitoringValues: {
    where: { field: { isDashboardVisible: true } },
    include: { field: true },
  },
  manualValues: {
    where: { field: { isDashboardVisible: true } },
    include: { field: true },
  },
} as const;

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        serializeValue(item),
      ]),
    );
  }
  return value ?? null;
}

function latestDate(values: Array<Date | string | null | undefined>): Date | null {
  let latest: Date | null = null;
  for (const value of values) {
    if (!value) continue;
    const candidate = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(candidate.getTime())) continue;
    if (!latest || candidate.getTime() > latest.getTime()) latest = candidate;
  }
  return latest;
}

function normalizeReason(value: unknown, required = false): string | null {
  if (value === undefined || value === null) {
    if (required) throw new BadRequestException('reason is required');
    return null;
  }
  if (typeof value !== 'string') throw new BadRequestException('reason must be text');
  const reason = value.trim();
  if (!reason && required) throw new BadRequestException('reason is required');
  if (reason.length > 2000) throw new BadRequestException('reason is too long');
  return reason || null;
}

function normalizeManualText(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'object') {
    throw new BadRequestException('NSC Assignment must be text');
  }
  const text = String(value).trim();
  if (text.length > 200) throw new BadRequestException('NSC Assignment value is too long');
  return text || null;
}

function nullableText(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return String(value);
}

function assignmentFromAuditSnapshot(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const root = snapshot as Record<string, any>;
  const candidates = [
    root.subject?.nscAssignment,
    root.subject?.nsc,
    root.subject?.fieldValues?.nsc,
    root.fieldValues?.nsc,
  ];
  const value = candidates.find(
    (candidate) => candidate !== undefined && candidate !== null && candidate !== '',
  );
  return value === undefined ? null : String(value);
}

@Injectable()
export class SubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureField(
    db: DatabaseClient,
    key: string,
    label: string,
    sourceType: SourceType,
    valueType: ValueType,
    manual = false,
    displayOrder?: number,
  ) {
    const orderUpdate = displayOrder === undefined ? {} : { displayOrder };
    return db.monitoringField.upsert({
      where: { key },
      update: {
        label,
        sourceType,
        valueType,
        isDashboardVisible: true,
        isManuallyEditable: manual,
        ...orderUpdate,
      },
      create: {
        key,
        label,
        sourceType,
        valueType,
        isDashboardVisible: true,
        isManuallyEditable: manual,
        displayOrder: displayOrder ?? 0,
      },
    });
  }

  projectEffectiveFields(subject: any) {
    return buildEffectiveFieldProjection(subject);
  }

  mapSubject(subject: any, effectiveFields = this.projectEffectiveFields(subject)) {
    const fieldValues = Object.fromEntries(
      effectiveFields.map((field: any) => [field.key, field.value]),
    );
    const updatedAt = latestDate([
      subject.updatedAt,
      ...(subject.monitoringValues ?? []).map((value: any) => value.updatedAt),
      ...(subject.manualValues ?? []).map((value: any) => value.updatedAt),
    ]);
    const lastSyncedAt = latestDate([
      subject.lastSyncedAt,
      ...(subject.monitoringValues ?? []).map((value: any) => value.sourceUpdatedAt),
    ]);
    const stage1Status = calculateStage1Status({
      registrationDate: subject.registrationDate,
      centralReviewDueDate: this.dateOrNull(fieldValues.central_review_due_date),
      nscAssignment: fieldValues.nsc,
      fieldValues,
      asOf: subject.statusCalculatedAt ?? new Date(),
    });
    const domainStatuses = aggregateStage1DomainStatuses(
      stage1Status.fieldStatuses,
    );

    return {
      id: subject.id,
      subjectNumber: subject.subjectNumber,
      zeroId: subject.subjectNumber,
      c1SubjectId: subject.c1SubjectId ?? null,
      screeningNumber: subject.screeningNumber ?? null,
      site: subject.site?.code ?? subject.site?.name ?? null,
      siteCode: subject.site?.code ?? null,
      siteName: subject.site?.name ?? null,
      registrationDate: isoOrNull(subject.registrationDate),
      nsc: fieldValues.nsc ?? null,
      nscAssignment: fieldValues.nsc ?? null,
      nccComments: fieldValues.ncc_comments ?? null,
      sampleSubmissionStatus: fieldValues.sample_submission_status ?? null,
      centralReviewDueDate: fieldValues.central_review_due_date ?? null,
      stage1DueDate:
        fieldValues.central_review_due_date ?? isoOrNull(subject.stage1DueDate),
      registrationMonitoringStatus: fieldValues.registration_monitoring_status ?? null,
      mainConsentType: fieldValues.main_consent_type ?? null,
      mainConsentMonitoringStatus: fieldValues.main_consent_monitoring_status ?? null,
      mainConsentDelegated: fieldValues.main_consent_delegated ?? null,
      germlineConsentType: fieldValues.germline_consent_type ?? null,
      germlineConsentMonitoringStatus:
        fieldValues.germline_consent_monitoring_status ?? null,
      germlineConsentDelegated: fieldValues.germline_consent_delegated ?? null,
      currentOncologistRecorded: fieldValues.current_oncologist_recorded ?? false,
      oncologistEmailRecorded: fieldValues.oncologist_email_recorded ?? false,
      patientStateRecorded: fieldValues.patient_state_recorded ?? false,
      patientPostcodeRecorded: fieldValues.patient_postcode_recorded ?? false,
      patientEventsMonitoringStatus:
        fieldValues.patient_events_monitoring_status ?? null,
      cohortAtRegistration: fieldValues.cohort_at_registration ?? null,
      cohortAtRegistrationVerificationStatus:
        fieldValues.cohort_at_registration_verification_status ?? null,
      postRegistrationCohortStatus:
        fieldValues.post_registration_cohort_status ?? null,
      confirmedCohort: fieldValues.confirmed_cohort ?? null,
      confirmedCohortVerificationStatus:
        fieldValues.confirmed_cohort_verification_status ?? null,
      centralReviewCohort: fieldValues.central_review_cohort ?? null,
      tumourCollectionDate: fieldValues.tumour_collection_date ?? null,
      tumourLinkVerificationStatus:
        fieldValues.tumour_link_verification_status ?? null,
      germlineCollectionDate: fieldValues.germline_collection_date ?? null,
      germlineLinkVerificationStatus:
        fieldValues.germline_link_verification_status ?? null,
      finalSampleReceivedDate: fieldValues.final_sample_received_date ?? null,
      sampleComments: fieldValues.sample_comments ?? null,
      essentialDocumentsStatus: fieldValues.essential_documents_status ?? null,
      gpsMonitoringStatus: fieldValues.gps_monitoring_status ?? null,
      diagnosisVisitVisible: fieldValues.diagnosis_visit_visible ?? false,
      centralReviewStatus: fieldValues.sample_submission_status ?? null,
      centralReviewSent:
        stage1Status.fieldStatuses.sample_submission_status === 'COMPLETE',
      domainStatuses,
      overallStatus: subject.overallStatus,
      trafficLight: subject.trafficLight,
      missingCount: subject.missingCount,
      pendingCount: subject.pendingCount,
      completeCount: subject.completeCount,
      overdueCount: subject.overdueCount,
      isHidden: subject.isHidden,
      hiddenReason: subject.hiddenReason ?? null,
      fieldValues,
      statusCalculatedAt: isoOrNull(subject.statusCalculatedAt),
      lastSyncedAt: isoOrNull(lastSyncedAt),
      lastSyncAt: isoOrNull(lastSyncedAt),
      createdAt: isoOrNull(subject.createdAt),
      updatedAt: isoOrNull(updatedAt),
    };
  }

  async list(query: any) {
    return this.listParsed(parseSubjectListQuery(query));
  }

  async listParsed(parsed: ParsedSubjectListQuery) {
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.subject.count({ where: parsed.where }),
      this.prisma.subject.findMany({
        where: parsed.where,
        include: SUBJECT_RELATIONS,
        orderBy: parsed.orderBy,
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
      }),
    ]);

    return {
      data: rows.map((subject) => this.mapSubject(subject)),
      pagination: {
        page: parsed.page,
        pageSize: parsed.pageSize,
        total,
        totalPages: Math.ceil(total / parsed.pageSize),
      },
    };
  }

  async listForExport(query: any) {
    const parsed = parseSubjectListQuery({ ...query, page: 1, pageSize: 100 });
    return this.listParsedForExport(parsed);
  }

  async listParsedForExport(parsed: ParsedSubjectListQuery) {
    const rows = await this.prisma.subject.findMany({
      where: parsed.where,
      include: SUBJECT_RELATIONS,
      orderBy: parsed.orderBy,
    });
    return rows.map((subject) => this.mapSubject(subject));
  }

  async listSelectionForExport(subjectIds: string[]) {
    const orderedIds = [...new Set(subjectIds)];
    if (!orderedIds.length) return [];
    const rows = await this.prisma.subject.findMany({
      where: { id: { in: orderedIds } },
      include: SUBJECT_RELATIONS,
    });
    const byId = new Map(rows.map((subject) => [subject.id, subject]));
    return orderedIds
      .map((id) => byId.get(id))
      .filter((subject): subject is NonNullable<typeof subject> => Boolean(subject))
      .map((subject) => this.mapSubject(subject));
  }

  private async getSubjectOrThrow(id: string, db: DatabaseClient = this.prisma) {
    const subject = await db.subject.findUnique({
      where: { id },
      include: SUBJECT_RELATIONS,
    });
    if (!subject) throw new NotFoundException('Subject not found');
    return subject;
  }

  private async lockSubjectForControlledWrite(db: DatabaseClient, id: string) {
    const rows = await db.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "Subject" WHERE "id" = ${id} FOR UPDATE`,
    );
    if (!rows.length) throw new NotFoundException('Subject not found');
  }

  private detailFromSubject(subject: any) {
    const fields = this.projectEffectiveFields(subject);
    const fieldValues = Object.fromEntries(fields.map((field: any) => [field.key, field.value]));
    const status = calculateStage1Status({
      registrationDate: subject.registrationDate,
      centralReviewDueDate: this.dateOrNull(fieldValues.central_review_due_date),
      nscAssignment: fieldValues.nsc,
      fieldValues,
      asOf: subject.statusCalculatedAt ?? new Date(),
    });
    const detailedFields = [...fields];
    const presentKeys = new Set(fields.map((field: any) => field.key));
    for (const definition of STAGE1_FIELD_DEFINITIONS) {
      if (presentKeys.has(definition.key)) continue;
      detailedFields.push({
        key: definition.key,
        label: definition.label,
        sourceType: stage1FieldSourceType(definition.key),
        origin: stage1FieldSourceType(definition.key),
        valueType: definition.valueType,
        value: null,
        displayOrder: definition.displayOrder,
        updatedAt: null,
        sourceUpdatedAt: null,
      });
    }
    detailedFields.sort(
      (left: any, right: any) =>
        (left.displayOrder ?? 0) - (right.displayOrder ?? 0) ||
        left.key.localeCompare(right.key),
    );
    const annotatedFields = detailedFields.map((field: any) => ({
      ...field,
      status: status.fieldStatuses[field.key] ?? null,
    }));

    return {
      subject: this.mapSubject(subject, fields),
      statusSummary: status,
      fields: annotatedFields,
      fieldValues,
      // Kept as an alias for existing clients while `fields` remains the
      // canonical, de-duplicated effective-field collection.
      monitoringValues: annotatedFields,
      manualFields: (subject.manualValues ?? []).map((value: any) => ({
        key: value.field.key,
        value: serializeValue(readTypedValue(value)),
        reason: value.reason,
        updatedAt: isoOrNull(value.updatedAt),
      })),
    };
  }

  private async detailWithDb(id: string, db: DatabaseClient) {
    return this.detailFromSubject(await this.getSubjectOrThrow(id, db));
  }

  async detail(id: string) {
    return this.detailWithDb(id, this.prisma);
  }

  async sensitiveSourceFields(id: string, user: RequestUser) {
    const subject = await this.getSubjectOrThrow(id);
    const snapshot = await this.prisma.clinicalOneSubjectSnapshot.findFirst({
      where: { subjectId: id },
      orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
      select: {
        capturedAt: true,
        sourceUpdatedAt: true,
        lastSyncRun: { select: { mappingVersion: true } },
        observations: {
          where: {
            fieldKey: { in: [...CLINICAL_ONE_SENSITIVE_OBSERVATION_KEYS] },
          },
          orderBy: [{ sourceUpdatedAt: 'desc' }, { id: 'desc' }],
          select: {
            fieldKey: true,
            valueType: true,
            isPresent: true,
            valueText: true,
            valueDate: true,
            sourceUpdatedAt: true,
          },
        },
      },
    });
    const apiAuthoritative = Boolean(
      snapshot &&
        (snapshot.lastSyncRun?.mappingVersion ===
          CLINICAL_ONE_SENSITIVE_MAPPING_VERSION ||
          snapshot.observations.length > 0),
    );
    const rawEvents = apiAuthoritative
      ? []
      : await this.prisma.rawC1Event.findMany({
          where: {
            subjectId: id,
            OR: CLINICAL_ONE_SENSITIVE_PROFILE_FIELDS.flatMap((field) =>
              field.csvSources.map((source) => ({
                visitTitle: source.visitTitle,
                formTitle: source.formTitle,
                questionLabel: source.questionLabel,
              })),
            ),
          },
          orderBy: [{ eventDateTime: 'desc' }, { createdAt: 'desc' }],
          select: {
            visitTitle: true,
            formTitle: true,
            questionLabel: true,
            typeOfChange: true,
            valueText: true,
            eventDateTime: true,
            createdAt: true,
          },
        });

    const observationByKey = new Map(
      (snapshot?.observations ?? []).map((observation) => [
        observation.fieldKey,
        observation,
      ]),
    );
    const fields = CLINICAL_ONE_SENSITIVE_PROFILE_FIELDS.map((definition) => {
      if (apiAuthoritative) {
        const observation = definition.observationKeys
          .map((key) => observationByKey.get(key))
          .find((entry) => entry?.isPresent);
        const value = observation
          ? observation.valueType === ValueType.DATE
            ? isoOrNull(observation.valueDate)
            : observation.valueText
          : null;
        return {
          key: definition.key,
          label: definition.label,
          section: definition.section,
          valueType: definition.valueType,
          value,
          source: {
            channel: 'CLINICAL_ONE_API' as const,
            mappingVersion:
              snapshot?.lastSyncRun?.mappingVersion ??
              CLINICAL_ONE_SENSITIVE_MAPPING_VERSION,
            observationKey: observation?.fieldKey ?? null,
            sourceUpdatedAt: isoOrNull(
              observation?.sourceUpdatedAt ?? snapshot?.sourceUpdatedAt,
            ),
          },
        };
      }

      const event = definition.csvSources
        .map((source) =>
          rawEvents.find(
            (entry) =>
              entry.visitTitle === source.visitTitle &&
              entry.formTitle === source.formTitle &&
              entry.questionLabel === source.questionLabel,
          ),
        )
        .find(Boolean);
      const removed = ['CLEARED', 'DELETED', 'REMOVED'].includes(
        (event?.typeOfChange ?? '').trim().toUpperCase(),
      );
      return {
        key: definition.key,
        label: definition.label,
        section: definition.section,
        valueType: definition.valueType,
        value: removed ? null : event?.valueText ?? null,
        source: event
          ? {
              channel: 'C1_CSV_BASELINE' as const,
              visitTitle: event.visitTitle,
              formTitle: event.formTitle,
              questionLabel: event.questionLabel,
              sourceUpdatedAt: isoOrNull(
                event.eventDateTime ?? event.createdAt,
              ),
            }
          : null,
      };
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        subjectId: id,
        action: 'SUBJECT_SENSITIVE_SOURCE_READ',
        entityType: 'Subject',
        entityId: id,
        afterJson: {
          access: 'ADMIN_ONLY',
          readOnly: true,
          sourceMode: apiAuthoritative
            ? 'CLINICAL_ONE_API'
            : 'C1_CSV_BASELINE',
          fieldCount: fields.length,
          populatedFieldCount: fields.filter((field) => field.value !== null)
            .length,
        },
        reason: 'Customer-authorised read-only subject identity access',
      },
    });

    return {
      subjectId: id,
      subjectNumber: subject.subjectNumber,
      classification: 'SENSITIVE_HEALTH_INFORMATION',
      access: 'ADMIN_ONLY',
      readOnly: true,
      sourceMode: apiAuthoritative
        ? 'CLINICAL_ONE_API'
        : 'C1_CSV_BASELINE',
      mappingVersion: snapshot?.lastSyncRun?.mappingVersion ?? null,
      sourceUpdatedAt: isoOrNull(
        snapshot?.sourceUpdatedAt ?? snapshot?.capturedAt,
      ),
      fields,
    };
  }

  async stageProjection(id: string, stageKey = STAGE1_KEY) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(stageKey)) {
      throw new BadRequestException('Invalid stage key');
    }
    await this.getSubjectOrThrow(id);
    const [stage, fields] = await Promise.all([
      this.prisma.subjectStageStatus.findUnique({
        where: { subjectId_stageKey: { subjectId: id, stageKey } },
      }),
      this.prisma.subjectFieldProjection.findMany({
        where: { subjectId: id, stageKey },
        orderBy: [{ displayOrder: 'asc' }, { fieldKey: 'asc' }],
      }),
    ]);
    if (
      stageKey === STAGE1_KEY &&
      stage &&
      stage.ruleVersion !== STAGE1_RULE_VERSION
    ) {
      throw new ConflictException(
        `Stage 1 projection uses retired rule version ${stage.ruleVersion}; queue a status recalculation for ${STAGE1_RULE_VERSION}`,
      );
    }
    return {
      stage,
      fields: fields.map((field) => ({
        ...field,
        value: serializeValue(readTypedValue(field)),
      })),
    };
  }

  recalculateStage1Projection(id: string, asOf = new Date()) {
    return this.prisma.$transaction(
      (transaction) => this.recalculateSubjectStatus(transaction, id, asOf),
      { maxWait: 5000, timeout: 30000 },
    );
  }

  private dateOrNull(value: unknown): Date | null {
    if (value === undefined || value === null || value === '') return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private typedStageValue(mapped: Stage1MappedField) {
    const typedValue = mapped.valueType === ValueType.DATE
      ? { valueDate: parseImportDateValue(mapped.value) }
      : makeTypedValue(mapped.valueType, mapped.value);
    return {
      valueText: null,
      valueDate: null,
      valueNumber: null,
      valueBoolean: null,
      valueJson: Prisma.DbNull,
      ...typedValue,
    };
  }

  private async recalculateSubjectStatus(
    db: DatabaseClient,
    subjectId: string,
    asOf = new Date(),
  ) {
    const subject = await this.getSubjectOrThrow(subjectId, db);
    const fields = this.projectEffectiveFields(subject);
    return persistStage1Projection(db, subject, fields, asOf);
  }

  /**
   * Projects one complete long-form C1 subject snapshot into Stage 1 fields.
   * The caller must preserve all rows for the subject, including REMOVED rows.
   */
  async recalculateStage1FromRows(
    subjectNumber: string,
    rows: any[],
    asOf = new Date(),
    database?: Prisma.TransactionClient,
  ) {
    const mappedFields = aggregateStage1Rows(rows);

    const project = async (tx: DatabaseClient) => {
        const subject = await tx.subject.findUnique({
          where: { subjectNumber },
          select: { id: true },
        });
        if (!subject) throw new NotFoundException('Subject not found after C1 import');

        const existingCatalog = await tx.monitoringField.findMany({
          where: { key: { in: STAGE1_C1_FIELD_KEYS } },
          select: {
            id: true,
            key: true,
            label: true,
            sourceType: true,
            valueType: true,
            isDashboardVisible: true,
            isManuallyEditable: true,
            displayOrder: true,
          },
        });
        const existingByKey = new Map(
          existingCatalog.map((field) => [field.key, field]),
        );
        const catalogByKey = new Map<string, { id: string }>();
        for (const definition of STAGE1_FIELD_DEFINITIONS) {
          const sourceType = stage1FieldSourceType(definition.key);
          const existingField = existingByKey.get(definition.key);
          const isCurrent =
            existingField &&
            existingField.label === definition.label &&
            existingField.sourceType === sourceType &&
            existingField.valueType === definition.valueType &&
            existingField.isDashboardVisible &&
            !existingField.isManuallyEditable &&
            existingField.displayOrder === definition.displayOrder;
          const catalogField = isCurrent
            ? existingField
            : await this.ensureField(
                tx,
                definition.key,
                definition.label,
                sourceType,
                definition.valueType,
                false,
                definition.displayOrder,
              );
          catalogByKey.set(definition.key, catalogField);
        }

        const hashes = mappedFields
          .map((field) => field.sourceRowHash)
          .filter((hash): hash is string => Boolean(hash));
        const rawEvents = hashes.length
          ? await tx.rawC1Event.findMany({
              where: { sourceRowHash: { in: hashes } },
              select: { id: true, sourceRowHash: true },
            })
          : [];
        const rawEventByHash = new Map(
          rawEvents
            .filter((event) => event.sourceRowHash)
            .map((event) => [event.sourceRowHash as string, event.id]),
        );

        const mappedKeys = new Set(mappedFields.map((field) => field.key));
        const staleFieldIds = STAGE1_C1_FIELD_KEYS
          .filter((key) => !mappedKeys.has(key))
          .map((key) => catalogByKey.get(key)?.id)
          .filter((id): id is string => Boolean(id));
        if (staleFieldIds.length) {
          await tx.monitoringValue.deleteMany({
            where: { subjectId: subject.id, fieldId: { in: staleFieldIds } },
          });
        }

        for (const mapped of mappedFields) {
          const field = catalogByKey.get(mapped.key);
          if (!field) throw new Error(`Stage 1 field not found: ${mapped.key}`);
          const value = this.typedStageValue(mapped);
          const sourceRawEventId = mapped.sourceRowHash
            ? rawEventByHash.get(mapped.sourceRowHash) ?? null
            : null;
          await tx.monitoringValue.upsert({
            where: {
              subjectId_fieldId: { subjectId: subject.id, fieldId: field.id },
            },
            update: {
              ...value,
              sourceRawEventId,
              sourceUpdatedAt: mapped.sourceUpdatedAt ?? null,
            },
            create: {
              subjectId: subject.id,
              fieldId: field.id,
              ...value,
              sourceRawEventId,
              sourceUpdatedAt: mapped.sourceUpdatedAt ?? null,
            },
          });
        }

        const status = await this.recalculateSubjectStatus(tx, subject.id, asOf);
        return {
          subjectId: subject.id,
          subjectNumber,
          mappedFieldCount: mappedFields.length,
          status,
        };
    };
    if (database) return project(database);
    return this.prisma.$transaction(
      (tx) => project(tx),
      { maxWait: 5000, timeout: 30000 },
    );
  }

  async updateManualFields(id: string, body: any, user: RequestUser) {
    if (!Array.isArray(body?.fields) || body.fields.length !== 1) {
      throw new BadRequestException('fields must contain exactly one NSC Assignment update');
    }
    const item = body.fields[0];
    if (!item || item.key !== 'nsc') {
      throw new BadRequestException(
        'Only NSC Assignment is dashboard-editable. Other C1-EDC fields are read-only and must be corrected in C1-EDC.',
      );
    }
    const value = normalizeManualText(item.value);
    const reason = normalizeReason(body.reason);

    return this.prisma.$transaction(async (tx) => {
      await this.lockSubjectForControlledWrite(tx, id);
      const before = await this.detailWithDb(id, tx);
      if (normalizeManualText(before.fieldValues?.nsc) === value) return before;
      const field = await this.ensureField(
        tx,
        'nsc',
        'NSC Assignment',
        SourceType.MANUAL,
        ValueType.TEXT,
        true,
        10,
      );

      if (value === null) {
        await tx.manualValue.deleteMany({ where: { subjectId: id, fieldId: field.id } });
      } else {
        await tx.manualValue.upsert({
          where: { subjectId_fieldId: { subjectId: id, fieldId: field.id } },
          update: { valueText: value, reason, updatedById: user.id },
          create: {
            subjectId: id,
            fieldId: field.id,
            valueText: value,
            reason,
            updatedById: user.id,
          },
        });
      }

      await this.recalculateSubjectStatus(tx, id);
      const after = await this.detailWithDb(id, tx);
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          subjectId: id,
          action: 'MANUAL_FIELD_UPDATE',
          entityType: 'ManualValue',
          beforeJson: makeJsonSafeRow(before),
          afterJson: makeJsonSafeRow(after),
          reason,
        },
      });
      return after;
    }, { maxWait: 5000, timeout: 30000 });
  }

  async audit(id: string) {
    await this.getSubjectOrThrow(id);
    const entries = await this.prisma.auditLog.findMany({
      where: { subjectId: id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return entries.map(auditSummary);
  }

  async history(id: string, query: SubjectHistoryQueryDto) {
    await this.getSubjectOrThrow(id);
    const where: Prisma.AuditLogWhereInput = {
      subjectId: id,
      ...(query.action ? { action: query.action } : {}),
    };
    const [total, entries] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          actorUser: { select: { id: true, name: true } },
        },
      }),
    ]);
    return {
      data: entries.map((entry) => ({
        ...auditSummary(entry),
        actor: entry.actorUser ?? null,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async assignmentHistory(id: string, query: SubjectHistoryQueryDto) {
    await this.getSubjectOrThrow(id);
    const where: Prisma.AuditLogWhereInput = {
      subjectId: id,
      action: 'MANUAL_FIELD_UPDATE',
    };
    const [total, entries] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          actorUser: { select: { id: true, name: true } },
        },
      }),
    ]);
    return {
      data: entries.map((entry) => ({
        id: entry.id,
        subjectId: entry.subjectId,
        fieldKey: 'nsc',
        previousValue: assignmentFromAuditSnapshot(entry.beforeJson),
        value: assignmentFromAuditSnapshot(entry.afterJson),
        reason: entry.reason ?? null,
        actor: entry.actorUser ?? null,
        createdAt: isoOrNull(entry.createdAt),
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async upsertSubjectFromImport(
    row: any,
    userId: string,
    importBatchId?: string,
    database?: Prisma.TransactionClient,
  ) {
    const identity = extractSubjectIdentity(row);
    if (!identity.subjectNumber) {
      throw new BadRequestException('Missing subjectNumber / Subject Number');
    }

    const siteIdentity = extractSiteIdentity(row, identity);
    const registrationValue = extractRegistrationDateValue(row);
    const registrationDate = registrationValue === null
      ? undefined
      : parseImportDateValue(registrationValue);
    const isLongFormC1Row = Object.prototype.hasOwnProperty.call(
      row,
      'Question Label',
    );
    // Long-form C1 values are promoted only after the complete subject
    // snapshot has been replayed. This prevents partial fields from leaking
    // through if a row or the final projection fails.
    const mappedValues = isLongFormC1Row ? [] : mapC1MonitoringFields(row);
    const nscAssignment = extractNscAssignment(row);
    const sourceRowHash = row.__sourceRowHash ?? computeSourceRowHash(row);
    const eventDateTime = this.tryDate(row['Date & Time']);
    const rawJson = makeJsonSafeRow(row);
    const syncedAt = new Date();

    const upsert = async (tx: DatabaseClient) => {
        const site = await tx.site.upsert({
          where: { code: siteIdentity.code },
          // Existing curated names take precedence over C1 spelling variants.
          update: {},
          create: { code: siteIdentity.code, name: siteIdentity.name },
        });

        const existing = await tx.subject.findUnique({
          where: { subjectNumber: identity.subjectNumber },
          select: { id: true },
        });
        const subject = await tx.subject.upsert({
          where: { subjectNumber: identity.subjectNumber },
          update: {
            c1SubjectId: identity.c1SubjectId ?? undefined,
            screeningNumber: identity.screeningNumber ?? undefined,
            siteId: site.id,
            registrationDate,
            lastSyncedAt: syncedAt,
          },
          create: {
            subjectNumber: identity.subjectNumber,
            c1SubjectId: identity.c1SubjectId,
            screeningNumber: identity.screeningNumber,
            siteId: site.id,
            registrationDate: registrationDate ?? null,
            lastSyncedAt: syncedAt,
          },
        });

        const rawEvent = await tx.rawC1Event.upsert({
          where: { sourceRowHash },
          update: { subjectId: subject.id },
          create: {
            subjectId: subject.id,
            importBatchId,
            sourceRowHash,
            site: siteIdentity.name,
            subjectNumber: identity.subjectNumber,
            visitTitle: nullableText(row['Visit/Event Title']),
            formTitle: nullableText(row['Form Title']),
            questionLabel: nullableText(row['Question Label']),
            typeOfChange: nullableText(row['Type of Change']) ?? 'CREATED',
            valueText: nullableText(row.Value ?? row.value ?? row['NCC Comments']),
            eventDateTime,
            userName: nullableText(row['User Name']),
            rawJson,
          },
        });

        if (importBatchId) {
          const sourceRowNumber = Math.max(
            1,
            Number(row.__sourceRowNumber) || 1,
          );
          await tx.rawEventObservation.upsert({
            where: {
              importBatchId_rawEventId_sourceRowNumber: {
                importBatchId,
                rawEventId: rawEvent.id,
                sourceRowNumber,
              },
            },
            update: {},
            create: {
              importBatchId,
              rawEventId: rawEvent.id,
              sourceRowNumber,
            },
          });
        }

        for (const mappedValue of mappedValues) {
          const field = await this.ensureField(
            tx,
            mappedValue.key,
            mappedValue.label,
            mappedValue.sourceType,
            mappedValue.valueType,
            false,
          );
          const typedValue = mappedValue.valueType === ValueType.DATE
            ? { valueDate: parseImportDateValue(mappedValue.value) }
            : makeTypedValue(mappedValue.valueType, mappedValue.value);
          const clearedTypedValue = {
            valueText: null,
            valueDate: null,
            valueNumber: null,
            valueBoolean: null,
            valueJson: Prisma.DbNull,
            ...typedValue,
          };
          await tx.monitoringValue.upsert({
            where: { subjectId_fieldId: { subjectId: subject.id, fieldId: field.id } },
            update: {
              ...clearedTypedValue,
              sourceRawEventId: rawEvent.id,
              sourceUpdatedAt: eventDateTime ?? syncedAt,
            },
            create: {
              subjectId: subject.id,
              fieldId: field.id,
              ...clearedTypedValue,
              sourceRawEventId: rawEvent.id,
              sourceUpdatedAt: eventDateTime ?? syncedAt,
            },
          });
        }

        if (nscAssignment !== null) {
          const field = await this.ensureField(
            tx,
            'nsc',
            'NSC Assignment',
            SourceType.MANUAL,
            ValueType.TEXT,
            true,
            10,
          );
          const existingAssignment = await tx.manualValue.findUnique({
            where: {
              subjectId_fieldId: { subjectId: subject.id, fieldId: field.id },
            },
            select: { id: true },
          });
          if (!existingAssignment) {
            const initialized = await tx.manualValue.create({
              data: {
              subjectId: subject.id,
              fieldId: field.id,
              valueText: nscAssignment,
              reason: 'Baseline import',
              updatedById: userId,
              },
            });
            await tx.auditLog.create({
              data: {
                actorUserId: userId,
                subjectId: subject.id,
                action: 'CSV_NSC_ASSIGNMENT_INITIALIZED',
                entityType: 'ManualValue',
                entityId: initialized.id,
                beforeJson: { fieldKey: 'nsc', value: null },
                afterJson: {
                  fieldKey: 'nsc',
                  value: nscAssignment,
                  source: 'CSV_IMPORT',
                  importBatchId: importBatchId ?? null,
                },
                reason: 'Initialized an empty NSC assignment from baseline CSV',
              },
            });
          }
        }

        if (!isLongFormC1Row) {
          await this.recalculateSubjectStatus(tx, subject.id, syncedAt);
        }

        return { subject, inserted: !existing };
    };
    if (database) return upsert(database);
    return this.prisma.$transaction(
      (tx) => upsert(tx),
      { maxWait: 5000, timeout: 30000 },
    );
  }

  private tryDate(value: any) {
    if (!value) return null;
    try {
      return parseImportDateValue(value);
    } catch {
      return null;
    }
  }
}
