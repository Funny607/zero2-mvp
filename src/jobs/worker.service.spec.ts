import { Logger } from '@nestjs/common';
import { BackgroundJobType, JobStatus } from '@prisma/client';
import { WorkerService } from './worker.service';

describe('WorkerService dispatch', () => {
  let loggerError: jest.SpyInstance;
  let loggerWarn: jest.SpyInstance;

  beforeEach(() => {
    loggerError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    loggerWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    loggerError.mockRestore();
    loggerWarn.mockRestore();
  });

  const job = {
    id: 'job-1',
    type: BackgroundJobType.IMPORT_CSV,
    status: JobStatus.RUNNING,
  } as any;

  it('completes a handled import with the batch counters', async () => {
    const jobs = {
      updateProgress: jest.fn(),
      complete: jest.fn(),
      fail: jest.fn(),
    };
    const handler = {
      handle: jest.fn().mockResolvedValue({
        status: JobStatus.PARTIAL_SUCCESS,
        totalRows: 10,
        failedRows: 2,
      }),
    };
    const worker = new WorkerService(
      jobs as any,
      handler as any,
      {} as any,
      {} as any,
    );

    await worker.processClaimedJob(job);

    expect(jobs.complete).toHaveBeenCalledWith(
      'job-1',
      expect.any(String),
      JobStatus.PARTIAL_SUCCESS,
      { total: 10, processed: 10, failed: 2 },
    );
    expect(jobs.fail).not.toHaveBeenCalled();
  });

  it('persists unexpected handler failures for retry', async () => {
    const error = new Error('database unavailable');
    const jobs = {
      updateProgress: jest.fn(),
      complete: jest.fn(),
      fail: jest.fn(),
    };
    const handler = { handle: jest.fn().mockRejectedValue(error) };
    const worker = new WorkerService(
      jobs as any,
      handler as any,
      {} as any,
      {} as any,
    );

    await worker.processClaimedJob(job);

    expect(jobs.fail).toHaveBeenCalledWith('job-1', expect.any(String), error);
  });

  it('dispatches a Stage 1 status recalculation job', async () => {
    const jobs = {
      updateProgress: jest.fn(),
      complete: jest.fn(),
      fail: jest.fn(),
    };
    const statusHandler = {
      handle: jest.fn().mockResolvedValue({
        status: JobStatus.SUCCESS,
        total: 12,
        processed: 12,
        failed: 0,
      }),
    };
    const worker = new WorkerService(
      jobs as any,
      {} as any,
      statusHandler as any,
      {} as any,
    );

    await worker.processClaimedJob({
      ...job,
      type: BackgroundJobType.RECALCULATE_STATUS,
    });

    expect(statusHandler.handle).toHaveBeenCalled();
    expect(jobs.complete).toHaveBeenCalledWith(
      'job-1',
      expect.any(String),
      JobStatus.SUCCESS,
      { total: 12, processed: 12, failed: 0 },
    );
  });

  it('dispatches a durable Clinical One fixture sync job', async () => {
    const jobs = {
      updateProgress: jest.fn(),
      complete: jest.fn(),
      fail: jest.fn(),
    };
    const clinicalOneHandler = {
      handle: jest.fn().mockResolvedValue({
        status: JobStatus.SUCCESS,
        total: 2,
        processed: 2,
        failed: 0,
      }),
    };
    const worker = new WorkerService(
      jobs as any,
      {} as any,
      {} as any,
      {} as any,
      clinicalOneHandler as any,
    );

    await worker.processClaimedJob({
      ...job,
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
    });

    expect(clinicalOneHandler.handle).toHaveBeenCalledTimes(1);
    expect(jobs.complete).toHaveBeenCalledWith(
      'job-1',
      expect.any(String),
      JobStatus.SUCCESS,
      { total: 2, processed: 2, failed: 0 },
    );
  });

  it('registers an idle heartbeat and marks the instance stopped on shutdown', async () => {
    const jobs = {
      recoverStaleJobs: jest.fn().mockResolvedValue(0),
      enqueueDailyStatusRecalculation: jest.fn().mockResolvedValue(null),
      claimNext: jest.fn(),
    };
    const registry = {
      register: jest.fn().mockResolvedValue(undefined),
      heartbeat: jest.fn().mockResolvedValue(true),
      stop: jest.fn().mockResolvedValue(true),
    };
    const worker = new WorkerService(
      jobs as any,
      {} as any,
      {} as any,
      registry as any,
    );
    jobs.claimNext.mockImplementation(async () => {
      worker.stop();
      return null;
    });

    await worker.run();

    expect(registry.register).toHaveBeenCalledTimes(1);
    expect(registry.heartbeat).toHaveBeenCalledWith(
      expect.any(Object),
      'IDLE',
      null,
    );
    expect(registry.stop).toHaveBeenCalledTimes(1);
  });

  it('checks the durable Clinical One schedule before claiming work', async () => {
    const jobs = {
      recoverStaleJobs: jest.fn().mockResolvedValue(0),
      enqueueDailyStatusRecalculation: jest.fn().mockResolvedValue(null),
      claimNext: jest.fn(),
    };
    const registry = {
      register: jest.fn().mockResolvedValue(undefined),
      heartbeat: jest.fn().mockResolvedValue(true),
      stop: jest.fn().mockResolvedValue(true),
    };
    const syncService = {
      enqueueDueScheduledSync: jest.fn().mockResolvedValue(null),
    };
    const worker = new WorkerService(
      jobs as any,
      {} as any,
      {} as any,
      registry as any,
      undefined,
      syncService as any,
    );
    jobs.claimNext.mockImplementation(async () => {
      worker.stop();
      return null;
    });

    await worker.run();

    expect(syncService.enqueueDueScheduledSync).toHaveBeenCalledTimes(1);
    expect(jobs.claimNext).toHaveBeenCalledTimes(1);
  });

  it('stops before claiming more work when heartbeat ownership is lost', async () => {
    const jobs = {
      recoverStaleJobs: jest.fn().mockResolvedValue(0),
      enqueueDailyStatusRecalculation: jest.fn().mockResolvedValue(null),
      claimNext: jest.fn(),
    };
    const registry = {
      register: jest.fn().mockResolvedValue(undefined),
      heartbeat: jest.fn().mockResolvedValue(false),
      stop: jest.fn().mockResolvedValue(false),
    };
    const worker = new WorkerService(
      jobs as any,
      {} as any,
      {} as any,
      registry as any,
    );

    await worker.run();

    expect(jobs.claimNext).not.toHaveBeenCalled();
    expect(registry.stop).toHaveBeenCalledTimes(1);
  });
});
