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
});
