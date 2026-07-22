import { BackgroundJobType, JobStatus } from '@prisma/client';
import { StatusRecalculationJobHandler } from './status-recalculation-job.handler';

describe('StatusRecalculationJobHandler', () => {
  const job = {
    id: 'job-1',
    type: BackgroundJobType.RECALCULATE_STATUS,
    status: JobStatus.RUNNING,
    payloadJson: {
      stageKey: 'stage1',
      asOf: '2026-07-21T00:00:00.000Z',
    },
  } as any;

  it('recalculates every subject against one fixed asOf timestamp', async () => {
    const prisma = {
      subject: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]),
      },
    };
    const subjects = {
      recalculateStage1Projection: jest.fn().mockResolvedValue({}),
    };
    const heartbeat = jest.fn();
    const handler = new StatusRecalculationJobHandler(
      prisma as any,
      subjects as any,
    );

    await expect(handler.handle(job, heartbeat)).resolves.toEqual(
      expect.objectContaining({
        status: JobStatus.SUCCESS,
        total: 2,
        processed: 2,
        failed: 0,
      }),
    );
    expect(subjects.recalculateStage1Projection).toHaveBeenCalledTimes(2);
    expect(subjects.recalculateStage1Projection).toHaveBeenCalledWith(
      'a',
      new Date('2026-07-21T00:00:00.000Z'),
    );
    expect(heartbeat).toHaveBeenCalledWith(2, 2, 0);
  });

  it('rejects an unsupported stage before touching subjects', async () => {
    const handler = new StatusRecalculationJobHandler(
      { subject: { count: jest.fn() } } as any,
      {} as any,
    );

    await expect(
      handler.handle(
        { ...job, payloadJson: { stageKey: 'stage2', asOf: '2026-07-21' } },
        jest.fn(),
      ),
    ).rejects.toThrow('Unsupported status-recalculation stage');
  });
});
