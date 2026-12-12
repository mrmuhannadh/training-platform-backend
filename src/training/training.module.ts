import { Module } from '@nestjs/common';
import { TrainingController } from './training.controller';
import { MaterialsController } from './materials.controller';
import { ExtractionService } from './extraction.service';

@Module({ controllers: [TrainingController, MaterialsController], providers: [ExtractionService] })
export class TrainingModule {}
