import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { PasswordChangeRequiredGuard } from './common/guards/password-change-required.guard';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth.module';
import { DashboardModule } from './modules/dashboard.module';
import { ImportModule } from './modules/import.module';
import { OperationsModule } from './modules/operations.module';
import { SubjectsModule } from './modules/subjects.module';
import { SyncModule } from './modules/sync.module';
import { ConfigurationModule } from './configuration/configuration.module';
import { ReportsModule } from './reports/reports.module';
import { RuntimeModule } from './runtime/runtime.module';
import { SavedFilterModule } from './saved-filters/saved-filter.module';
import { UsersModule } from './users/users.module';
import { ObservabilityModule } from './observability/observability.module';
import { RateLimitGuard } from './observability/rate-limit.guard';
import { AccessTelemetryMiddleware } from './observability/access-telemetry.middleware';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    SubjectsModule,
    ImportModule,
    DashboardModule,
    SyncModule,
    OperationsModule,
    ConfigurationModule,
    SavedFilterModule,
    ReportsModule,
    RuntimeModule,
    UsersModule,
    ObservabilityModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PasswordChangeRequiredGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AccessTelemetryMiddleware).forRoutes('*');
  }
}
