import { FileType } from '@prisma/client';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { streamImportRows } from './import-file.parser';

describe('streamImportRows', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'zero2-csv-'));
  });

  afterEach(async () => rm(directory, { recursive: true, force: true }));

  it('finds a C1 header after the report preamble without loading the file', async () => {
    const filePath = join(directory, 'subject-data.csv');
    await writeFile(
      filePath,
      [
        '\uFEFFClinical One Subject Data Report',
        '',
        'Subject Number,Site,Question Label,Value',
        'Z08-0001,Adelaide,Remote monitoring complete?,Yes',
        'Z08-0002,Adelaide,Remote monitoring complete?,No',
      ].join('\n'),
    );

    const rows: any[] = [];
    for await (const row of streamImportRows(filePath, FileType.CSV)) rows.push(row);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        subjectNumber: 'Z08-0001',
        __sourceRowNumber: 4,
        __sourceRowHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
  });
});
