import { describe, expect, it } from 'vitest';
import { normalizePermissions } from './permissions';

describe('role permission fallback', () => {
  it('keeps permissions returned by the backend as the source of truth', () => {
    expect(normalizePermissions('ADMIN', ['subject:read'])).toEqual(['subject:read']);
    expect(normalizePermissions('ADMIN', [])).toEqual([]);
  });

  it('supports the batch 6 contract while older seeded sessions are replaced', () => {
    expect(normalizePermissions('DATA_MANAGER')).toEqual(
      expect.arrayContaining(['import:manage', 'report:manage']),
    );
    expect(normalizePermissions('READ_ONLY')).not.toContain('audit:read');
  });
});
