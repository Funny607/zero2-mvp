import { ExportController, csvEscape } from './export.controller';

describe('subject CSV export', () => {
  it('neutralizes spreadsheet formulas while preserving CSV quoting', () => {
    expect(csvEscape('=HYPERLINK("https://example.test")')).toBe(
      '"\'=HYPERLINK(""https://example.test"")"',
    );
    expect(csvEscape('normal, comment')).toBe('"normal, comment"');
  });

  it('exports Stage 1 columns without serializing the nested field map', async () => {
    const subjectsService = {
      listForExport: jest.fn().mockResolvedValue([
        {
          zeroId: 'Z08-0001',
          patientStateRecorded: true,
          patientPostcodeRecorded: true,
          centralReviewStatus: 'Pending',
          fieldValues: {
            oncologist_email_recorded: 'sensitive@example.test',
          },
        },
      ]),
    };
    const csv = await new ExportController(subjectsService as any).subjects({});

    expect(csv).toContain('cohortAtRegistrationVerificationStatus');
    expect(csv).toContain('tumourLinkVerificationStatus');
    expect(csv).toContain('statusCalculatedAt');
    expect(csv).not.toContain('fieldValues');
    expect(csv).not.toContain('sensitive@example.test');
  });

  it('exports only the selected subjects in the displayed order', async () => {
    const subjectsService = {
      listSelectionForExport: jest.fn().mockResolvedValue([
        { zeroId: 'Z08-0002' },
        { zeroId: 'Z08-0001' },
      ]),
    };
    const controller = new ExportController(subjectsService as any);

    const csv = await controller.selectedSubjects({
      subjectIds: ['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'],
    });

    expect(subjectsService.listSelectionForExport).toHaveBeenCalledWith([
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ]);
    expect(csv.indexOf('Z08-0002')).toBeLessThan(csv.indexOf('Z08-0001'));
  });
});
