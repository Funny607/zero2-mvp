import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma.service';
import { WorkerRegistryService } from '../runtime/worker-registry.service';
import { FileStorageService } from '../storage/file-storage.service';

@ApiTags('health')
@Controller({ path: 'health', version: API_VERSIONS })
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorageService,
    private readonly workers: WorkerRegistryService,
  ) {}

  @Public()
  @Get('live')
  live() {
    return { status: 'ok' as const };
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) httpResponse: Response) {
    const dependencies = await this.dependencyState();
    if (dependencies.database && dependencies.storage) {
      return {
        status: 'ready' as const,
        database: 'reachable' as const,
        storage: 'writable' as const,
      };
    }
    httpResponse.status(HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: 'not_ready',
      database: dependencies.database ? 'reachable' : 'unreachable',
      storage: dependencies.storage ? 'writable' : 'unavailable',
    };
  }

  @Public()
  @Get('system')
  async system(@Res({ passthrough: true }) httpResponse: Response) {
    const dependencies = await this.dependencyState();
    let activeWorkers = 0;
    let workerHealthy = false;
    if (dependencies.database) {
      try {
        const summary = await this.workers.activeSummary();
        activeWorkers = summary.activeInstances;
        workerHealthy = summary.healthy;
      } catch {
        workerHealthy = false;
      }
    }
    const result = {
      status: dependencies.database && dependencies.storage && workerHealthy
        ? ('operational' as const)
        : ('degraded' as const),
      database: dependencies.database
        ? ('reachable' as const)
        : ('unreachable' as const),
      storage: dependencies.storage
        ? ('writable' as const)
        : ('unavailable' as const),
      worker: workerHealthy ? ('reachable' as const) : ('unreachable' as const),
      activeWorkers,
    };
    if (result.status === 'operational') return result;
    httpResponse.status(HttpStatus.SERVICE_UNAVAILABLE);
    return result;
  }

  private async dependencyState() {
    const [database, storage] = await Promise.all([
      this.databaseReachable(),
      this.storageReady(),
    ]);
    return { database, storage };
  }

  private async databaseReachable(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private async storageReady(): Promise<boolean> {
    try {
      await this.storage.assertReady();
      return true;
    } catch {
      return false;
    }
  }
}
