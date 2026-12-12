import { Module } from '@nestjs/common';
import { QuizzesController } from './quizzes.controller';
import { AiService } from '../ai/ai.service';
import { QuizGeneratorService } from '../ai/quiz-generator.service';

@Module({ controllers: [QuizzesController], providers: [AiService, QuizGeneratorService] })
export class QuizzesModule {}
