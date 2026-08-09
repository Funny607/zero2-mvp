import {
  ClinicalOneProbeSubjectSelectionError,
  resolveClinicalOneProbeSubjectId,
} from './clinical-one-probe-subject-selection';

const SUBJECT_ID = '11111111111111111111111111111111';

describe('Clinical One probe subject selection', () => {
  it('keeps Stage A subject-free when no selector is configured', async () => {
    const client = { findSubjectIdByExactNumber: jest.fn() };

    await expect(resolveClinicalOneProbeSubjectId({}, client)).resolves.toBeUndefined();
    expect(client.findSubjectIdByExactNumber).not.toHaveBeenCalled();
  });

  it('accepts one explicit uppercase Oracle subject ID without lookup', async () => {
    const client = { findSubjectIdByExactNumber: jest.fn() };

    await expect(
      resolveClinicalOneProbeSubjectId({ C1_PROBE_SUBJECT_ID: SUBJECT_ID }, client),
    ).resolves.toBe(SUBJECT_ID);
    expect(client.findSubjectIdByExactNumber).not.toHaveBeenCalled();
  });

  it('resolves an exact subject number without returning the number', async () => {
    const client = {
      findSubjectIdByExactNumber: jest.fn().mockResolvedValue(SUBJECT_ID),
    };

    await expect(
      resolveClinicalOneProbeSubjectId(
        { C1_PROBE_SUBJECT_NUMBER: 'Z08-0001' },
        client,
      ),
    ).resolves.toBe(SUBJECT_ID);
    expect(client.findSubjectIdByExactNumber).toHaveBeenCalledWith('Z08-0001');
  });

  it.each([
    [
      {
        C1_PROBE_SUBJECT_ID: SUBJECT_ID,
        C1_PROBE_SUBJECT_NUMBER: 'Z08-0001',
      },
      'SUBJECT_SELECTOR_AMBIGUOUS',
    ],
    [{ C1_PROBE_SUBJECT_ID: 'invalid' }, 'SUBJECT_ID_INVALID'],
    [{ C1_PROBE_SUBJECT_NUMBER: '../private' }, 'SUBJECT_NUMBER_INVALID'],
  ])('rejects unsafe or ambiguous selectors %#', async (environment, code) => {
    const client = { findSubjectIdByExactNumber: jest.fn() };

    let error: unknown;
    try {
      await resolveClinicalOneProbeSubjectId(environment, client);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneProbeSubjectSelectionError);
    expect(error).toMatchObject({ code });
    expect(client.findSubjectIdByExactNumber).not.toHaveBeenCalled();
  });

  it('reports no exact match without exposing the subject number', async () => {
    const client = { findSubjectIdByExactNumber: jest.fn().mockResolvedValue(null) };

    let error: unknown;
    try {
      await resolveClinicalOneProbeSubjectId(
        { C1_PROBE_SUBJECT_NUMBER: 'Z08-0001' },
        client,
      );
    } catch (caught) {
      error = caught;
    }

    expect(error).toMatchObject({ code: 'SUBJECT_NUMBER_NOT_FOUND' });
    expect(String(error)).not.toContain('Z08-0001');
  });
});
