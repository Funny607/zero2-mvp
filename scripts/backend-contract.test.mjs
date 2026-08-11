import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  canonicalize,
  freezeOpenApiDocument,
  sha256,
  stableJson,
} from './backend-contract.mjs';

test('contract serialization is deterministic and hashed from exact bytes', () => {
  const left = stableJson({ z: 1, nested: { b: 2, a: 1 } });
  const right = stableJson({ nested: { a: 1, b: 2 }, z: 1 });
  assert.equal(left, right);
  assert.equal(sha256(left), sha256(right));
  assert.deepEqual(canonicalize({ b: 1, a: 2 }), { a: 2, b: 1 });
});

test('frozen OpenAPI retains only the standardized v1 runtime contract', () => {
  const source = {
    openapi: '3.0.0',
    info: { title: 'test', version: 'old' },
    paths: {
      '/api/example': {
        get: { operationId: 'Example_get[0]', responses: { 200: { description: '' } } },
      },
      '/api/v1/example': {
        get: {
          operationId: 'Example_get[1]_v1',
          security: [{ bearer: [] }],
          responses: {
            200: {
              description: '',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/JsonObject' },
                },
              },
            },
            400: { description: 'Invalid request' },
            401: { description: 'Authentication required' },
            403: { description: 'Insufficient permission' },
            500: { description: 'Unexpected server error' },
          },
        },
      },
    },
    components: { schemas: {}, securitySchemes: {} },
  };
  const frozen = freezeOpenApiDocument(source, '2.8.0-rc.1');
  assert.deepEqual(Object.keys(frozen.paths), ['/api/v1/example']);
  const operation = frozen.paths['/api/v1/example'].get;
  assert.equal(operation.operationId, 'Example_get');
  assert.ok(operation.responses['200'].content['application/json']);
  assert.ok(operation.responses['401']);
  assert.ok(operation.responses['403']);
  assert.ok(operation.responses['500']);
});

test('checked-in authorization contract covers every role and known permission', async () => {
  const contract = JSON.parse(
    await readFile(new URL('../contracts/authorization.v1.json', import.meta.url)),
  );
  const roles = Object.keys(contract.rolePermissions);
  assert.deepEqual(roles.sort(), [
    'ADMIN',
    'AUDITOR',
    'DATA_MANAGER',
    'NCC_MONITOR',
    'READ_ONLY',
  ]);
  const knownPermissions = new Set(Object.values(contract.rolePermissions).flat());
  assert.equal(contract.routes.length, 77);
  const routeKeys = new Set(
    contract.routes.map((route) => `${route.method} ${route.path}`),
  );
  assert.ok(routeKeys.has('POST /api/v1/export/subjects/selection'));
  assert.ok(routeKeys.has('GET /api/v1/users'));
  assert.ok(routeKeys.has('POST /api/v1/auth/change-password'));
  assert.ok(routeKeys.has('GET /api/v1/subjects/{id}/sensitive-source-fields'));
  assert.ok(knownPermissions.has('subject:sensitive:read'));
  assert.ok(!routeKeys.has('POST /api/v1/subjects/{id}/field-overrides'));
  assert.ok(!routeKeys.has('GET /api/v1/subjects/{id}/field-overrides'));
  assert.ok(!routeKeys.has('PATCH /api/v1/subjects/{id}/field-overrides/{overrideId}/deactivate'));
  assert.ok(!routeKeys.has('PATCH /api/v1/subjects/{id}/hidden'));
  for (const route of contract.routes) {
    assert.match(route.path, /^\/api\/v1\//);
    assert.ok(route.public || route.authenticatedOnly || route.permissions.length > 0);
    for (const permission of route.permissions) {
      assert.ok(knownPermissions.has(permission), `${route.method} ${route.path}`);
    }
  }
});
