import { Module } from '@nestjs/common';
import { ClinicalOneClientFactory } from './clinical-one.factory';

@Module({
  providers: [ClinicalOneClientFactory],
  exports: [ClinicalOneClientFactory],
})
export class ClinicalOneModule {}
