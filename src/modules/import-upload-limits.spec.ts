import express from 'express';
import multer, { memoryStorage } from 'multer';
import request from 'supertest';
import { BASELINE_UPLOAD_LIMITS } from './import.controller';

function uploadTestApp() {
  const app = express();
  const upload = multer({
    storage: memoryStorage(),
    limits: BASELINE_UPLOAD_LIMITS,
  }).single('file');

  app.post('/upload', upload, (req, res) => {
    res.status(200).json({
      fileName: req.file?.originalname,
      size: req.file?.size,
    });
  });
  app.use((error: any, _req: any, res: any, _next: any) => {
    res.status(400).json({ code: error?.code, message: error?.message });
  });
  return app;
}

describe('baseline multipart upload limits', () => {
  it('accepts the single CSV file allowed by the import endpoint', async () => {
    const response = await request(uploadTestApp())
      .post('/upload')
      .attach('file', Buffer.from('subjectNumber,site\nZ08-001,Z08\n'), {
        filename: 'baseline.csv',
        contentType: 'text/csv',
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      fileName: 'baseline.csv',
      size: 31,
    });
  });

  it('continues to reject an additional multipart field', async () => {
    const response = await request(uploadTestApp())
      .post('/upload')
      .attach('file', Buffer.from('subjectNumber,site\nZ08-001,Z08\n'), {
        filename: 'baseline.csv',
        contentType: 'text/csv',
      })
      .field('unexpected', 'value');

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('LIMIT_FIELD_COUNT');
  });
});
