import { readFileSync } from 'fs';
import { join } from 'path';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { parseClinicalOneMappingDocument } from './clinical-one-mapping';
import {
  parseClinicalOneMappingMetadataCatalogue,
  parseClinicalOneStudyDesign,
  parseClinicalOneVisitFormQuestionCsv,
  validateClinicalOneMappingAgainstMetadata,
} from './clinical-one-mapping.metadata';

function mapping() {
  return parseClinicalOneMappingDocument(
    JSON.parse(
      readFileSync(
        join(
          process.cwd(),
          'config',
          'clinical-one',
          'zero2-test-stage1-1.0.0.37-v1.json',
        ),
        'utf8',
      ),
    ),
  );
}

function metadataFromMapping() {
  const document = mapping();
  return {
    visitFormQuestions: document.sources.map((source) => ({
      visitId: source.visitId,
      visitTitle: source.visitTitle,
      formId: source.formId,
      formTitle: source.formTitle,
      itemId: source.itemId,
      questionLabel: source.questionLabel,
    })),
    studyDesignItems: document.sources.map((source) => ({
      formId: source.formId,
      formTitle: source.formTitle,
      itemId: source.itemId,
      itemRefName: source.itemRefName,
      questionLabel: source.questionLabel,
      questionType: source.questionType,
      studyVersion: '1.0.0.37',
    })),
  };
}

describe('Clinical One mapping metadata validation', () => {
  it('validates every configured source and its question type', () => {
    const report = validateClinicalOneMappingAgainstMetadata(
      mapping(),
      metadataFromMapping(),
    );

    expect(report).toMatchObject({
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v1',
      sourceCount: 25,
      fieldCount: 30,
      studyVersions: ['1.0.0.37'],
    });
    expect(report.itemIds).toHaveLength(25);
    expect(report.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it('fails closed when a visit mapping label drifts', () => {
    const metadata = metadataFromMapping();
    metadata.visitFormQuestions[0] = {
      ...metadata.visitFormQuestions[0],
      questionLabel: 'Changed label',
    };

    expect(() =>
      validateClinicalOneMappingAgainstMetadata(mapping(), metadata),
    ).toThrow(/VISIT_MAPPING_REGISTRATION_LAST_NAME/);
  });

  it('parses the supplied visit/form/question CSV contract strictly', () => {
    const visitId = 'A'.repeat(32);
    const formId = 'B'.repeat(32);
    const itemId = 'C'.repeat(32);
    const rows = parseClinicalOneVisitFormQuestionCsv(
      [
        'visit_id,visit_name,form_id,form_name,question_id,question_name,funny_chars',
        `${visitId},Registration,${formId},Patient Demographics,${itemId},Last name,English`,
      ].join('\n'),
    );

    expect(rows).toEqual([
      {
        visitId,
        visitTitle: 'Registration',
        formId,
        formTitle: 'Patient Demographics',
        itemId,
        questionLabel: 'Last name',
      },
    ]);
    expect(() =>
      parseClinicalOneVisitFormQuestionCsv('visit_id,visit_name\nA,B'),
    ).toThrow(ClinicalOneConfigError);
  });

  it('parses only non-subject study design metadata', () => {
    const formId = 'B'.repeat(32);
    const itemId = 'C'.repeat(32);
    const rows = parseClinicalOneStudyDesign({
      status: 'success',
      result: [
        {
          formId,
          formTitle: 'Patient Demographics',
          items: [
            {
              id: itemId,
              refname: 'LNAME',
              studyVersion: '1.0.0.37',
              questionType: 'text',
              questionLabel: 'Last name',
            },
          ],
        },
      ],
    });

    expect(rows[0]).toMatchObject({
      itemRefName: 'LNAME',
      studyVersion: '1.0.0.37',
      questionType: 'text',
    });
  });

  it('parses a curated metadata catalogue with source hashes', () => {
    const metadata = metadataFromMapping();
    expect(
      parseClinicalOneMappingMetadataCatalogue({
        schemaVersion: 1,
        visitFormQuestionSha256: '0'.repeat(64),
        studyDesignSha256: '1'.repeat(64),
        ...metadata,
      }),
    ).toEqual(metadata);
  });
});
