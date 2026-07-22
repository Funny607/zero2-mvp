import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { constants, createReadStream } from 'fs';
import { access, mkdir, stat, unlink } from 'fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'path';
import { getUploadDirectory } from '../common/config/storage.config';

export type InspectedUpload = {
  originalName: string;
  storageKey: string;
  mimeType: string | null;
  sizeBytes: number;
  sha256: string;
};

@Injectable()
export class FileStorageService {
  private readonly root = getUploadDirectory();

  async assertReady(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const info = await stat(this.root);
    if (!info.isDirectory()) throw new Error('UPLOAD_DIR is not a directory');
    await access(this.root, constants.R_OK | constants.W_OK);
  }

  async inspectUpload(file: Express.Multer.File): Promise<InspectedUpload> {
    if (!file?.path) throw new BadRequestException('Persisted upload is required');
    const filePath = this.assertPathInRoot(file.path);
    const info = await stat(filePath);
    if (!info.isFile()) throw new BadRequestException('Uploaded path is not a file');
    if (info.size > Number.MAX_SAFE_INTEGER) {
      throw new BadRequestException('Uploaded file is too large');
    }
    const portableOriginalName = (file.originalname || 'upload.csv').replaceAll(
      '\\',
      '/',
    );
    const originalName = basename(portableOriginalName).slice(0, 255);
    return {
      originalName,
      storageKey: basename(filePath),
      mimeType: file.mimetype?.slice(0, 200) || null,
      sizeBytes: Number(info.size),
      sha256: await this.hashFile(filePath),
    };
  }

  resolveStorageKey(storageKey: string): string {
    if (!storageKey || basename(storageKey) !== storageKey) {
      throw new BadRequestException('Invalid stored file key');
    }
    return this.assertPathInRoot(resolve(this.root, storageKey));
  }

  async discardPath(filePath: string): Promise<void> {
    const safePath = this.assertPathInRoot(filePath);
    try {
      await unlink(safePath);
    } catch (error: any) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }

  private assertPathInRoot(filePath: string): string {
    const resolvedPath = resolve(filePath);
    const relativePath = relative(this.root, resolvedPath);
    if (
      !relativePath ||
      relativePath === '..' ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      if (!relativePath) return resolvedPath;
      throw new BadRequestException('Stored file path is outside UPLOAD_DIR');
    }
    return resolvedPath;
  }

  private async hashFile(filePath: string): Promise<string> {
    const hash = createHash('sha256');
    await new Promise<void>((resolvePromise, reject) => {
      const stream = createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', resolvePromise);
    });
    return hash.digest('hex');
  }
}
