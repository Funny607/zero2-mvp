import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { basename } from 'path';
import { loadClinicalOneMappingFile } from '../src/clinical-one/clinical-one-mapping';
import {
  parseClinicalOneStudyDesign,
  parseClinicalOneVisitFormQuestionCsv,
  validateClinicalOneMappingAgainstMetadata,
} from '../src/clinical-one/clinical-one-mapping.metadata';

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing required argument: ${name}`);
  }
  return value;
}

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

async function main(): Promise<void> {
  const mappingPath = argument('--mapping');
  const studyDesignPath = argument('--study-design');
  const visitMapPath = argument('--visit-map');
  const [mapping, studyDesignRaw, visitMapRaw] = await Promise.all([
    loadClinicalOneMappingFile(mappingPath),
    readFile(studyDesignPath),
    readFile(visitMapPath),
  ]);
  const report = validateClinicalOneMappingAgainstMetadata(mapping, {
    visitFormQuestions: parseClinicalOneVisitFormQuestionCsv(
      visitMapRaw.toString('utf8'),
    ),
    studyDesignItems: parseClinicalOneStudyDesign(
      JSON.parse(studyDesignRaw.toString('utf8')),
    ),
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        ...report,
        evidence: {
          studyDesignFile: basename(studyDesignPath),
          studyDesignSha256: sha256(studyDesignRaw),
          visitMapFile: basename(visitMapPath),
          visitMapSha256: sha256(visitMapRaw),
        },
      },
      null,
      2,
    )}\n`,
  );
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown validation error';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
