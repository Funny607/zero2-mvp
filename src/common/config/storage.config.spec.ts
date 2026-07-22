import { getUploadDirectory } from './storage.config';

describe('upload storage configuration', () => {
  it('resolves a local default and rejects a filesystem root', () => {
    expect(getUploadDirectory({} as NodeJS.ProcessEnv, '/workspace/app')).toBe(
      '/workspace/app/data/uploads',
    );
    expect(() =>
      getUploadDirectory({ UPLOAD_DIR: '/' } as NodeJS.ProcessEnv, '/workspace/app'),
    ).toThrow('filesystem root');
  });
});
