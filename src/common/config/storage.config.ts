import { parse, resolve } from 'path';

export function getUploadDirectory(
  environment = process.env,
  workingDirectory = process.cwd(),
): string {
  const configured = environment.UPLOAD_DIR?.trim();
  const directory = resolve(configured || resolve(workingDirectory, 'data', 'uploads'));
  if (directory === parse(directory).root) {
    throw new Error('UPLOAD_DIR cannot be a filesystem root');
  }
  return directory;
}
