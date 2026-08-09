import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './app.module';
import { apiDocsEnabled, configureApplication } from './bootstrap';

describe('application contract', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApplication(app, { enableApiDocs: true });
    await app.init();
  });

  afterAll(async () => app.close());

  it('serves both the legacy and v1 health routes with request IDs', async () => {
    const legacy = await request(app.getHttpServer()).get('/api/health/live').expect(200);
    const versioned = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);
    expect(legacy.body).toEqual({ status: 'ok' });
    expect(versioned.body).toEqual({ status: 'ok' });
    expect(versioned.headers['x-request-id']).toBeTruthy();
    expect(versioned.headers['cache-control']).toBe('no-store');
    expect(versioned.headers.pragma).toBe('no-cache');
    expect(versioned.headers['referrer-policy']).toBe('no-referrer');
    expect(versioned.headers['x-content-type-options']).toBe('nosniff');
  });

  it('publishes OpenAPI and rejects unknown DTO properties as problem details', async () => {
    const openApi = await request(app.getHttpServer())
      .get('/api/openapi.json')
      .expect(200);
    expect(openApi.body.info.version).toBe('2.8.0-rc.1');
    expect(openApi.body.paths['/api/v1/auth/login']).toBeDefined();
    expect(openApi.body.paths['/api/v1/import/baseline']).toBeDefined();
    expect(
      openApi.body.paths[
        '/api/v1/import/batches/{id}/errors/{errorId}/sensitive-details'
      ],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/jobs']).toBeDefined();
    expect(openApi.body.paths['/api/v1/jobs/{id}/retry']).toBeDefined();
    expect(openApi.body.paths['/api/v1/jobs/recalculate-status']).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/clinical-one/status']).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/clinical-one/runs']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/sync/clinical-one/runs/{id}'],
    ).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/sync/clinical-one/runs/{id}/retry'],
    ).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/sync/clinical-one/runs/{id}/reprocess'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/clinical-one/mappings']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/sync/clinical-one/mappings/{mappingVersion}'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/clinical-one/mapping']).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/clinical-one/schedule']).toBeDefined();
    expect(openApi.body.paths['/api/v1/sync/refresh']).toBeUndefined();
    expect(openApi.body.paths['/api/v1/subjects/{id}/stages/{stageKey}']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/subjects/stage-definitions/stage1'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/subjects/{id}/field-overrides']).toBeUndefined();
    expect(
      openApi.body.paths[
        '/api/v1/subjects/{id}/field-overrides/{overrideId}/deactivate'
      ],
    ).toBeUndefined();
    expect(openApi.body.paths['/api/v1/subjects/{id}/hidden']).toBeUndefined();
    expect(openApi.body.paths['/api/v1/export/subjects/selection']).toBeDefined();
    expect(openApi.body.paths['/api/v1/subjects/{id}/history']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/subjects/{id}/assignment-history'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/configurations/import']).toBeDefined();
    expect(
      openApi.body.paths[
        '/api/v1/configurations/{profileKey}/versions/{versionNumber}/validate'
      ],
    ).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/configurations/{profileKey}/query/subjects'],
    ).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/configurations/{profileKey}/filter-contract'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/saved-filters/sidebar']).toBeDefined();
    expect(openApi.body.paths['/api/v1/saved-filters']).toBeDefined();
    expect(openApi.body.paths['/api/v1/saved-filters/{id}']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/saved-filters/{id}/query/subjects'],
    ).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/saved-filters/{id}/export/subjects'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/subjects/{subjectId}/reports']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/subjects/{subjectId}/reports/rebuild'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/reports/{reportId}']).toBeDefined();
    expect(openApi.body.paths['/api/v1/health/system']).toBeDefined();
    expect(openApi.body.paths['/api/v1/health/operations']).toBeDefined();
    expect(
      openApi.body.paths['/api/v1/auth/login'].post.responses['429'],
    ).toBeDefined();
    expect(openApi.body.paths['/api/v1/audit/{id}/sensitive-details']).toBeDefined();

    const invalid = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: 'x', unexpected: true })
      .expect(400);
    expect(invalid.headers['content-type']).toContain('application/problem+json');
    expect(invalid.body).toEqual(
      expect.objectContaining({ status: 400, requestId: expect.any(String) }),
    );
  });

  it('keeps API documentation off by default in production', () => {
    expect(apiDocsEnabled({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(false);
    expect(
      apiDocsEnabled({
        NODE_ENV: 'production',
        ENABLE_API_DOCS: 'true',
      } as NodeJS.ProcessEnv),
    ).toBe(true);
  });
});
