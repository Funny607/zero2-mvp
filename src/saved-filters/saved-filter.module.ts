import { Module } from '@nestjs/common';
import { ConfigurationModule } from '../configuration/configuration.module';
import { SubjectsModule } from '../modules/subjects.module';
import { SavedFilterController } from './saved-filter.controller';
import { SavedFilterService } from './saved-filter.service';

@Module({
  imports: [ConfigurationModule, SubjectsModule],
  controllers: [SavedFilterController],
  providers: [SavedFilterService],
  exports: [SavedFilterService],
})
export class SavedFilterModule {}
