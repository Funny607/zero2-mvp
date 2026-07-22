import { BadRequestException } from '@nestjs/common';
import { ImportService } from './import.service';

describe('ImportService durable orchestration', () => {
  const upload = {
    path: '/safe/upload.csv',
    originalname: 'Subject Data.csv',
    mimetype: 'text/csv',
  } as Express.Multer.File;
  const user = { id: 'user-1' } as any;

  it('creates the file, job, and batch atomically and returns async status', async () => {
    const storedFile = {
      originalName: 'Subject Data.csv',
      storageKey: 'stored.csv',
      mimeType: 'text/csv',
      sizeBytes: 100,
      sha256: 'a'.repeat(64),
    };
    const prisma = {
      storedFile: {
        create: jest.fn(({ data }: any) => Promise.resolve({ ...data })),
      },
      backgroundJob: {
        create: jest.fn(({ data }: any) => Promise.resolve({ ...data })),
      },
      importBatch: {
        create: jest.fn(({ data }: any) => Promise.resolve({ ...data })),
      },
      $transaction: jest.fn((queries: Promise<any>[]) => Promise.all(queries)),
    };
    const files = {
      inspectUpload: jest.fn().mockResolvedValue(storedFile),
      discardPath: jest.fn(),
    };
    const service = new ImportService(prisma as any, files as any);

    const result = await service.start(upload, undefined, user);

    expect(result).toEqual(
      expect.objectContaining({
        accepted: true,
        mode: 'ASYNC',
        status: 'PENDING',
        jobId: expect.any(String),
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(files.discardPath).not.toHaveBeenCalled();
  });

  it('removes the persisted upload when the obsolete sync mode is requested', async () => {
    const files = { discardPath: jest.fn() };
    const service = new ImportService({} as any, files as any);
    await expect(service.start(upload, 'sync', user)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(files.discardPath).toHaveBeenCalledWith(upload.path);
  });
});
