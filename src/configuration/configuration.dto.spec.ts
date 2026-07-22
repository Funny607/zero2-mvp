import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  ConfiguredSubjectQueryDto,
  ImportConfigurationDocumentDto,
} from './configuration.dto';

describe('configuration DTO contracts', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });

  it('applies safe defaults to imported filters and configured queries', async () => {
    const imported = await pipe.transform(
      {
        schemaVersion: '1.0',
        profile: { key: 'test-profile', name: 'Test Profile' },
        filters: [
          {
            key: 'site',
            label: 'Site',
            sourceKind: 'BUILTIN',
            fieldKey: 'site',
            operator: 'IN',
            valueType: 'TEXT',
          },
        ],
      },
      { type: 'body', metatype: ImportConfigurationDocumentDto },
    );
    expect(imported.filters[0]).toEqual(
      expect.objectContaining({ isEnabled: true, displayOrder: 0 }),
    );

    const query = await pipe.transform(
      {},
      { type: 'body', metatype: ConfiguredSubjectQueryDto },
    );
    expect(query).toEqual(
      expect.objectContaining({ filters: [], page: 1, pageSize: 25 }),
    );
  });

  it('rejects a missing profile or null query-filter collection', async () => {
    await expect(
      pipe.transform(
        { schemaVersion: '1.0', filters: [] },
        { type: 'body', metatype: ImportConfigurationDocumentDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform(
        { filters: null },
        { type: 'body', metatype: ConfiguredSubjectQueryDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
