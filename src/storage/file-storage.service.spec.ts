import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileStorageService } from './file-storage.service';

describe('FileStorageService', () => {
  let directory: string;
  const originalUploadDirectory = process.env.UPLOAD_DIR;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'zero2-upload-'));
    process.env.UPLOAD_DIR = directory;
  });

  afterEach(async () => {
    if (originalUploadDirectory === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = originalUploadDirectory;
    await rm(directory, { recursive: true, force: true });
  });

  it('records a stable hash and resolves only keys inside the upload root', async () => {
    const content = 'subjectNumber,site\nZ08-001,Z08\n';
    const filePath = join(directory, 'stored.csv');
    await writeFile(filePath, content);
    const service = new FileStorageService();
    const inspected = await service.inspectUpload({
      path: filePath,
      originalname: '..\\Subject Data.csv',
      mimetype: 'text/csv',
    } as Express.Multer.File);

    expect(inspected).toEqual({
      originalName: 'Subject Data.csv',
      storageKey: 'stored.csv',
      mimeType: 'text/csv',
      sizeBytes: Buffer.byteLength(content),
      sha256: createHash('sha256').update(content).digest('hex'),
    });
    expect(service.resolveStorageKey('stored.csv')).toBe(filePath);
    expect(() => service.resolveStorageKey('../outside.csv')).toThrow(
      BadRequestException,
    );
  });

  it('verifies that the upload root is a writable directory', async () => {
    const service = new FileStorageService();
    await expect(service.assertReady()).resolves.toBeUndefined();
  });
});
