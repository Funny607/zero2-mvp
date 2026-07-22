import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { getUploadDirectory } from '../common/config/storage.config';

export const BASELINE_UPLOAD_LIMITS = {
  fileSize: 100 * 1024 * 1024,
  files: 1,
  fields: 0,
  parts: 2,
  fieldNameSize: 100,
} as const;

export const BASELINE_UPLOAD_OPTIONS = {
  storage: diskStorage({
    destination: (_request, _file, callback) => {
      try {
        const directory = getUploadDirectory();
        mkdirSync(directory, { recursive: true });
        callback(null, directory);
      } catch (error) {
        callback(error as Error, '');
      }
    },
    filename: (_request, _file, callback) => {
      callback(null, `${randomUUID()}.csv`);
    },
  }),
  fileFilter: (_request: unknown, file: Express.Multer.File, callback: any) => {
    if (extname(file.originalname || '').toLowerCase() !== '.csv') {
      callback(new BadRequestException('Only Clinical One CSV exports are supported'), false);
      return;
    }
    callback(null, true);
  },
  limits: BASELINE_UPLOAD_LIMITS,
};
