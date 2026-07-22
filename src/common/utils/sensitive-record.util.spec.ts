import {
  auditSummary,
  importErrorSummary,
} from './sensitive-record.util';

describe('sensitive list response mapping', () => {
  it('removes audit snapshots while reporting that details are available', () => {
    const result = auditSummary({
      id: 'audit-1',
      actorUserId: 'user-1',
      subjectId: 'subject-1',
      action: 'SUBJECT_UPDATED',
      entityType: 'Subject',
      entityId: 'subject-1',
      beforeJson: { nsc: 'OLD' },
      afterJson: { nsc: 'NEW' },
      reason: 'Correction',
      createdAt: new Date('2026-07-22T00:00:00.000Z'),
    });

    expect(result.sensitiveDetails).toEqual({ available: true, redacted: true });
    expect(result).not.toHaveProperty('beforeJson');
    expect(result).not.toHaveProperty('afterJson');
    expect(JSON.stringify(result)).not.toContain('OLD');
    expect(JSON.stringify(result)).not.toContain('NEW');
  });

  it('removes the raw import row from list responses', () => {
    const result = importErrorSummary({
      id: 'error-1',
      importBatchId: 'batch-1',
      rowNumber: 42,
      errorMessage: 'Invalid date',
      rawRow: { 'Subject Number': 'SENSITIVE-001' },
      createdAt: new Date('2026-07-22T00:00:00.000Z'),
    });

    expect(result.sensitiveDetails).toEqual({ available: true, redacted: true });
    expect(result).not.toHaveProperty('rawRow');
    expect(JSON.stringify(result)).not.toContain('SENSITIVE-001');
  });
});
