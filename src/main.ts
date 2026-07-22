import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApplication } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApplication(app);
  app.enableShutdownHooks();
  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`ZERO2 backend listening on port ${port}`);
}

void bootstrap().catch((error) => {
  new Logger('ApiBootstrap').error('API failed to start', error);
  process.exitCode = 1;
});
