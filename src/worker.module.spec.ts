import { Test } from '@nestjs/testing';
import { EntityLogService } from './observability/entity-log.service';
import { PrismaService } from './prisma.service';
import { WorkerModule } from './worker.module';

describe('WorkerModule', () => {
  it('composes the worker graph with background-job log dependencies', async () => {
    const module = await Test.createTestingModule({
      imports: [WorkerModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(module.get(EntityLogService)).toBeDefined();

    await module.close();
  });
});
