import { Injectable } from '@nestjs/common';
import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import { isClinicalOneApiSyncEnabled } from '../common/config/clinical-one-api-source.config';
import { controlledClinicalOneApprovedSubjectUatState } from '../common/config/clinical-one-uat.config';
import { ClinicalOneClient } from './clinical-one.client';
import { ClinicalOneSyncError } from './clinical-one.errors';
import { ClinicalOneClientFactory } from './clinical-one.factory';
import { mapClinicalOneSubjectSnapshot } from './clinical-one-mapping.engine';
import { ClinicalOneMappingProvider } from './clinical-one-mapping.provider';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingItemIds,
} from './clinical-one-mapping';
import { ClinicalOneMappingDocument } from './clinical-one-mapping.types';
import { ClinicalOneUatAcceptanceProvider } from './clinical-one-uat-acceptance.provider';
import {
  ClinicalOneSubjectSnapshotInput,
  ClinicalOneSyncJobPayload,
  ClinicalOneSyncSourceAdapter,
} from './clinical-one-sync.types';

interface ApiContext {
  mapping: ClinicalOneMappingDocument;
  client: ClinicalOneClient;
}

@Injectable()
export class ApiClinicalOneSyncSource implements ClinicalOneSyncSourceAdapter {
  readonly source = ClinicalOneSyncSource.API;
  private client?: ClinicalOneClient;
  private clientContext?: string;

  constructor(
    private readonly clientFactory: ClinicalOneClientFactory,
    private readonly mappingProvider: ClinicalOneMappingProvider,
    private readonly uatAcceptanceProvider: ClinicalOneUatAcceptanceProvider,
  ) {}

  beginJob(payload: ClinicalOneSyncJobPayload): void {
    this.disposeClient();
    this.clientContext = `${payload.studyId}:${payload.mode}`;
  }

  endJob(): void {
    this.disposeClient();
  }

  async discoverSubjectIds(
    payload: ClinicalOneSyncJobPayload,
  ): Promise<string[]> {
    const { client } = await this.context(payload);
    const approvedSubject = controlledClinicalOneApprovedSubjectUatState();
    if (approvedSubject.requested) {
      if (
        !approvedSubject.valid ||
        payload.execution !== ClinicalOneSyncExecution.REPROCESS ||
        payload.trigger !== 'MANUAL'
      ) {
        throw new ClinicalOneSyncError(
          'APPROVED_SUBJECT_UAT_CONFIGURATION_INVALID',
        );
      }
      const subjectNumber =
        process.env.C1_UAT_APPROVED_SUBJECT_NUMBER?.trim() ?? '';
      const subjectId = await client.findSubjectIdByExactNumber(subjectNumber);
      if (!subjectId) {
        throw new ClinicalOneSyncError('APPROVED_SUBJECT_NOT_FOUND');
      }
      return [subjectId];
    }
    if (payload.execution === ClinicalOneSyncExecution.FULL) {
      return [...new Set(await client.getAllSubjectIds())];
    }

    const subjectIds: string[] = [];
    const seen = new Set<string>();
    const collect = (events: Array<{ subjects: string[] }>) => {
      for (const event of events) {
        for (const subjectId of event.subjects) {
          if (!seen.has(subjectId)) {
            seen.add(subjectId);
            subjectIds.push(subjectId);
          }
        }
      }
    };
    const windowStart = new Date(payload.windowStart);
    const windowEnd = new Date(payload.windowEnd);
    collect((await client.getIncrementalSubjectEvents({
      startDate: windowStart,
      endDate: windowEnd,
    })).events);
    return subjectIds;
  }

  async loadSubjectSnapshot(
    payload: ClinicalOneSyncJobPayload,
    c1SubjectId: string,
  ): Promise<ClinicalOneSubjectSnapshotInput> {
    const { mapping, client } = await this.context(payload);
    const subject = await client.getSubject(c1SubjectId);
    if (subject.id !== c1SubjectId) {
      throw new ClinicalOneSyncError('SUBJECT_ID_MISMATCH');
    }
    if (!mapping.studyVersions.includes(subject.studyVersion)) {
      throw new ClinicalOneSyncError('UNMAPPED_STUDY_VERSION');
    }

    const itemIds = clinicalOneMappingItemIds(mapping);
    const visitIds = clinicalOneMappingAssociationVisitIds(mapping);
    const [items, ...associationResponses] = await Promise.all([
      client.getSubjectItems(c1SubjectId, itemIds),
      ...visitIds.map((visitId) =>
        client.getFormAssociations(c1SubjectId, visitId),
      ),
    ]);

    return mapClinicalOneSubjectSnapshot(mapping, {
      subject,
      items,
      associationDataElements: associationResponses.flatMap(
        (response) => response.dataElements,
      ),
      formAssociations: associationResponses.flatMap(
        (response) => response.formsAssociations,
      ),
    });
  }

  private async context(payload: ClinicalOneSyncJobPayload): Promise<ApiContext> {
    if (payload.source !== this.source) {
      throw new ClinicalOneSyncError('WRONG_SYNC_SOURCE');
    }
    if (!isClinicalOneApiSyncEnabled()) {
      throw new ClinicalOneSyncError('API_SOURCE_NOT_ENABLED');
    }
    const { mapping } = await this.mappingProvider.get(payload.mappingVersion);
    if (mapping.status !== 'PUBLISHED' || mapping.activationBlockers.length > 0) {
      throw new ClinicalOneSyncError('MAPPING_NOT_PUBLISHED');
    }
    if (mapping.studyId !== payload.studyId) {
      throw new ClinicalOneSyncError('MAPPING_STUDY_MISMATCH');
    }
    if (mapping.mode !== payload.mode) {
      throw new ClinicalOneSyncError('MAPPING_MODE_MISMATCH');
    }
    await this.uatAcceptanceProvider.assertAuthorized(payload);
    return { mapping, client: this.clientFor(payload) };
  }

  private clientFor(payload: ClinicalOneSyncJobPayload): ClinicalOneClient {
    const context = `${payload.studyId}:${payload.mode}`;
    if (this.clientContext && this.clientContext !== context) {
      throw new ClinicalOneSyncError('CLIENT_CONTEXT_MISMATCH');
    }
    if (this.client) {
      return this.client;
    }
    this.client = this.clientFactory.createFor(payload.studyId, payload.mode);
    this.clientContext = context;
    return this.client;
  }

  private disposeClient(): void {
    this.client?.dispose?.();
    this.client = undefined;
    this.clientContext = undefined;
  }
}
