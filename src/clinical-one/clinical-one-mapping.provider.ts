import { Injectable } from '@nestjs/common';
import { resolve } from 'path';
import { ClinicalOneConfigError } from './clinical-one.errors';
import {
  clinicalOneMappingFingerprint,
  loadClinicalOneMappingFile,
} from './clinical-one-mapping';
import { ClinicalOneMappingDocument } from './clinical-one-mapping.types';

const MAPPING_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export interface ClinicalOneLoadedMapping {
  mapping: ClinicalOneMappingDocument;
  fingerprint: string;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

@Injectable()
export class ClinicalOneMappingProvider {
  private readonly mappingDirectory = resolve(
    process.cwd(),
    'config',
    'clinical-one',
  );
  private readonly mappings = new Map<
    string,
    Promise<ClinicalOneLoadedMapping>
  >();

  async get(mappingVersion: string): Promise<ClinicalOneLoadedMapping> {
    if (!MAPPING_VERSION_PATTERN.test(mappingVersion)) {
      throw new ClinicalOneConfigError(
        'Clinical One mapping version is not registered',
      );
    }
    const existing = this.mappings.get(mappingVersion);
    if (existing) return existing;

    const pending = this.load(mappingVersion);
    this.mappings.set(mappingVersion, pending);
    try {
      return await pending;
    } catch (error) {
      if (this.mappings.get(mappingVersion) === pending) {
        this.mappings.delete(mappingVersion);
      }
      throw error;
    }
  }

  private async load(mappingVersion: string): Promise<ClinicalOneLoadedMapping> {
    let mapping: ClinicalOneMappingDocument;
    try {
      mapping = await loadClinicalOneMappingFile(
        resolve(this.mappingDirectory, `${mappingVersion}.json`),
      );
    } catch (error) {
      if (error instanceof ClinicalOneConfigError) throw error;
      throw new ClinicalOneConfigError(
        'Clinical One mapping version is not registered',
      );
    }
    if (mapping.mappingVersion !== mappingVersion) {
      throw new ClinicalOneConfigError(
        'Clinical One mapping version does not match its registration',
      );
    }
    deepFreeze(mapping);
    return Object.freeze({
      mapping,
      fingerprint: clinicalOneMappingFingerprint(mapping),
    });
  }
}
