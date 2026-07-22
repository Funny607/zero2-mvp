import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerService } from './jobs/worker.service';
import { WorkerModule } from './worker.module';

async function bootstrapWorker() {
  const logger = new Logger('WorkerBootstrap');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  try {
    const worker = app.get(WorkerService);

    const requestStop = (signal: string) => {
      logger.log(`Received ${signal}; stopping after the current job`);
      worker.stop();
    };

    process.once('SIGTERM', () => requestStop('SIGTERM'));
    process.once('SIGINT', () => requestStop('SIGINT'));

    await worker.run();
  } finally {
    await app.close();
  }
}

void bootstrapWorker().catch((error) => {
  new Logger('WorkerBootstrap').error('Worker failed to start or stopped unexpectedly', error);
  process.exitCode = 1;
});
