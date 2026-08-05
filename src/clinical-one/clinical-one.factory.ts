import { Injectable } from '@nestjs/common';
import { ClinicalOneClient, ClinicalOneClientDependencies } from './clinical-one.client';
import { loadClinicalOneConfig } from './clinical-one.config';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { ClinicalOneMode } from './clinical-one.types';

@Injectable()
export class ClinicalOneClientFactory {
  create(
    environment: NodeJS.ProcessEnv = process.env,
    dependencies: ClinicalOneClientDependencies = {},
  ): ClinicalOneClient {
    return new ClinicalOneClient(loadClinicalOneConfig(environment), dependencies);
  }

  createFor(
    studyId: string,
    mode: ClinicalOneMode,
    environment: NodeJS.ProcessEnv = process.env,
    dependencies: ClinicalOneClientDependencies = {},
  ): ClinicalOneClient {
    const config = loadClinicalOneConfig(environment);
    if (config.studyId !== studyId || config.mode !== mode) {
      throw new ClinicalOneConfigError(
        'Clinical One client configuration does not match the sync job',
      );
    }
    return new ClinicalOneClient(config, dependencies);
  }
}
