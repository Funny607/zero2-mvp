import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { AuthController } from './modules/auth.controller';
import { AuthService } from './modules/auth.service';
import { SubjectsController } from './modules/subjects.controller';
import { SubjectsService } from './modules/subjects.service';
import { ImportController } from './modules/import.controller';
import { ImportService } from './modules/import.service';
import { DashboardController } from './modules/dashboard.controller';
import { DashboardService } from './modules/dashboard.service';
import { AnalyticsController } from './modules/analytics.controller';
import { ExportController } from './modules/export.controller';
import { SyncController } from './modules/sync.controller';
import { SyncService } from './modules/sync.service';
import { AuditController } from './modules/audit.controller';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'change-me-in-real-env',
      signOptions: { expiresIn: process.env.JWT_EXPIRES_IN || '8h' },
    }),
  ],
  controllers: [
    AuthController,
    SubjectsController,
    ImportController,
    DashboardController,
    AnalyticsController,
    ExportController,
    SyncController,
    AuditController,
  ],
  providers: [
    PrismaService,
    AuthService,
    SubjectsService,
    ImportService,
    DashboardService,
    SyncService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
