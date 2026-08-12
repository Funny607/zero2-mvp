import {
  INestApplication,
  ValidationPipe,
  VERSION_NEUTRAL,
  VersioningType,
} from '@nestjs/common';
import {
  DocumentBuilder,
  OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';
import {
  getCorsOrigins,
  getTrustedProxyCidrs,
} from './common/config/security.config';
import { APPLICATION_VERSION } from './common/constants/application.constants';
import { HttpProblemDetailsFilter } from './common/filters/http-problem-details.filter';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { securityResponseMiddleware } from './common/middleware/security-response.middleware';
import { standardizeOpenApiDocument } from './common/openapi/standardize-openapi';

export type ApplicationOptions = {
  enableApiDocs?: boolean;
};

export function apiDocsEnabled(environment = process.env): boolean {
  const configured = environment.ENABLE_API_DOCS?.trim().toLowerCase();
  if (configured) return configured === 'true';
  return environment.NODE_ENV !== 'production';
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('ZERO2 Monitoring API')
    .setDescription(
      'Versioned backend contract for ZERO2 monitoring and data operations',
    )
    .setVersion(APPLICATION_VERSION)
    .addBearerAuth()
    .build();
  return standardizeOpenApiDocument(SwaggerModule.createDocument(app, config));
}

export function configureApplication(
  app: INestApplication,
  options: ApplicationOptions = {},
) {
  const express = app.getHttpAdapter().getInstance() as {
    set(name: string, value: unknown): void;
  };
  const trustedProxyCidrs = getTrustedProxyCidrs();
  express.set('trust proxy', trustedProxyCidrs.length > 0 ? trustedProxyCidrs : false);
  app.use(requestIdMiddleware);
  app.use(securityResponseMiddleware);
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: VERSION_NEUTRAL,
  });
  app.enableCors({ origin: getCorsOrigins(), credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    }),
  );
  app.useGlobalFilters(new HttpProblemDetailsFilter());

  if (options.enableApiDocs ?? apiDocsEnabled()) {
    const documentFactory = () => createOpenApiDocument(app);
    SwaggerModule.setup('api/docs', app, documentFactory, {
      jsonDocumentUrl: 'api/openapi.json',
    });
  }

  return app;
}
