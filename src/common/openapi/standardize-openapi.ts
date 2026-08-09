import { OpenAPIObject } from '@nestjs/swagger';
import {
  OperationObject,
  ResponseObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

const HTTP_METHODS = new Set([
  'delete',
  'get',
  'head',
  'options',
  'patch',
  'post',
  'put',
]);
const MUTATION_METHODS = new Set(['delete', 'patch', 'post', 'put']);

function problemResponse(description: string): ResponseObject {
  return {
    description,
    content: {
      'application/problem+json': {
        schema: { $ref: '#/components/schemas/ProblemDetails' },
      },
    },
  };
}

function isArrayResponsePath(routePath: string) {
  const logicalPath = routePath.replace(/^\/api(?:\/v1)?/, '');
  return new Set([
    '/analytics/by-site',
    '/analytics/by-status',
    '/audit',
  ]).has(logicalPath);
}

function isCsvResponsePath(routePath: string) {
  const logicalPath = routePath.replace(/^\/api(?:\/v1)?/, '');
  return new Set([
    '/export/subjects',
    '/saved-filters/{id}/export/subjects',
  ]).has(logicalPath);
}

function addSuccessSchema(routePath: string, operation: OperationObject) {
  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    if (!/^2\d\d$/.test(status) || !response || '$ref' in response) continue;
    if (isCsvResponsePath(routePath)) {
      response.content = {
        'text/csv': { schema: { type: 'string' } },
      };
      continue;
    }
    if (response.content || status === '204') continue;
    response.content = {
      'application/json': {
        schema: isArrayResponsePath(routePath)
          ? {
              type: 'array',
              items: { $ref: '#/components/schemas/JsonObject' },
            }
          : { $ref: '#/components/schemas/JsonObject' },
      },
    };
  }
}

export function standardizeOpenApiDocument(source: OpenAPIObject): OpenAPIObject {
  const document = structuredClone(source);
  for (const [routePath, pathItem] of Object.entries(document.paths ?? {})) {
    for (const [method, candidate] of Object.entries(pathItem ?? {})) {
      if (!HTTP_METHODS.has(method) || !candidate || Array.isArray(candidate)) {
        continue;
      }
      const operation = candidate as OperationObject;
      operation.responses ??= {};
      operation.responses['400'] ??= problemResponse('Invalid request');
      if (MUTATION_METHODS.has(method)) {
        operation.responses['429'] ??= problemResponse(
          'Request rate limit exceeded',
        );
      }
      if (Array.isArray(operation.security) && operation.security.length > 0) {
        operation.responses['401'] ??= problemResponse(
          'Authentication required',
        );
        operation.responses['403'] ??= problemResponse(
          'Insufficient permission',
        );
      }
      operation.responses['500'] ??= problemResponse(
        'Unexpected server error',
      );
      addSuccessSchema(routePath, operation);
    }
  }

  document.components ??= {};
  document.components.schemas ??= {};
  document.components.schemas.JsonObject = {
    type: 'object',
    additionalProperties: true,
    description:
      'JSON object response. Runtime response signatures are additionally enforced by the Phase 6 E2E regression pack.',
  };
  document.components.schemas.ProblemDetails = {
    type: 'object',
    additionalProperties: false,
    required: [
      'type',
      'title',
      'status',
      'detail',
      'instance',
      'requestId',
      'timestamp',
    ],
    properties: {
      type: { type: 'string', format: 'uri-reference' },
      title: { type: 'string' },
      status: { type: 'integer', minimum: 400, maximum: 599 },
      detail: { type: 'string' },
      instance: { type: 'string' },
      requestId: { type: 'string' },
      timestamp: { type: 'string', format: 'date-time' },
      errors: {
        type: 'array',
        items: { type: 'string' },
      },
    },
  };
  return document;
}
