import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { AuditService } from '../shared/audit.service';
import { ProgressService } from '../shared/progress.service';
import { QuizGeneratorService } from '../ai/quiz-generator.service';
import { GenerateQuizDto, QuestionDto, SubmitDto, UpdateQuizDto } from './quizzes.dto';

const shuffle = <T,>(a: T[]) => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const GRACE_MS = 30_000;

@ApiTags('quizzes')
@ApiBearerAuth()
@Controller()
export class QuizzesController {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private progress: ProgressService,
    private generator: QuizGeneratorService,
  ) {}

  // ================= Team Leader =================

  @Roles('TEAM_LEADER')
  @Post('quizzes/generate')
  async generate(@CurrentUser() u: any, @Body() dto: GenerateQuizDto) {
    const mod = await this.prisma.trainingModule.findUnique({
      where: { id: dto.moduleId }, include: { materials: { orderBy: { sequence: 'asc' } } },
    });
    if (!mod) throw new NotFoundException();
    const sources = mod.materials
      .map((m) => ({ id: m.id, title: m.title, text: m.extractedText || m.content || '' }))
      .filter((s) => s.text.trim().length > 50);
    if (sources.length === 0) {
      throw new BadRequestException('No readable text in this module yet. Upload a PDF/DOCX or add text content first.');
    }
    const questions = await this.generator.generate(sources, {
      count: dto.numQuestions, difficulty: dto.difficulty, types: dto.types,
    });

    const settings = { passMark: dto.passMark ?? 70, timeLimitMin: dto.timeLimitMin ?? null, maxAttempts: dto.maxAttempts ?? 3 };
    const quiz = await this.prisma.$transaction(async (tx) => {
      const q = await tx.quiz.upsert({
        where: { moduleId: dto.moduleId },
        update: { ...settings, status: 'DRAFT' },
        create: { moduleId: dto.moduleId, ...settings },
      });
      await tx.question.deleteMany({ where: { quizId: q.id } });
      await tx.question.createMany({
        data: questions.map((g, i) => ({ quizId: q.id, position: i, ...g })),
      });
      return q;
    });
    await this.audit.log(u.id, 'GENERATE_QUIZ', 'Quiz', quiz.id, { count: questions.length });
    return { quizId: quiz.id, generated: questions.length };
  }

  @Roles('TEAM_LEADER')
  @Patch('quizzes/:id')
  async updateQuiz(@CurrentUser() u: any, @Param('id') id: string, @Body() dto: UpdateQuizDto) {
    const q = await this.prisma.quiz.update({ where: { id }, data: dto });
    await this.audit.log(u.id, 'UPDATE_QUIZ', 'Quiz', id, dto);
    return q;
  }

  @Roles('TEAM_LEADER')
  @Post('quizzes/:id/questions')
  async addQuestion(@Param('id') quizId: string, @Body() dto: QuestionDto) {
    this.validateQuestion(dto);
    const position = await this.prisma.question.count({ where: { quizId } });
    return this.prisma.question.create({
      data: { quizId, position, type: dto.type!, text: dto.text!, options: dto.options!, correctAnswer: dto.correctAnswer!, explanation: dto.explanation, difficulty: dto.difficulty ?? 'MEDIUM' },
    });
  }

  @Roles('TEAM_LEADER')
  @Patch('questions/:id')
  async editQuestion(@Param('id') id: string, @Body() dto: QuestionDto) {
    const old = await this.prisma.question.findUnique({ where: { id } });
    if (!old) throw new NotFoundException();
    this.validateQuestion({ ...old, ...dto } as any);
    return this.prisma.question.update({ where: { id }, data: dto });
  }

  @Roles('TEAM_LEADER')
  @Delete('questions/:id')
  async deleteQuestion(@Param('id') id: string) {
    await this.prisma.question.delete({ where: { id } });
    return { ok: true };
  }

  @Roles('TEAM_LEADER')
  @Post('quizzes/:id/publish')
  async publish(@CurrentUser() u: any, @Param('id') id: string) {
    const count = await this.prisma.question.count({ where: { quizId: id } });
    if (count === 0) throw new BadRequestException('Add at least one question before publishing');
    await this.prisma.quiz.update({ where: { id }, data: { status: 'PUBLISHED' } });
    await this.audit.log(u.id, 'PUBLISH_QUIZ', 'Quiz', id);
    return { ok: true };
  }

  @Roles('TEAM_LEADER')
  @Get('quizzes/:id/attempts')
  async attempts(@Param('id') id: string) {
    const rows = await this.prisma.quizAttempt.findMany({
      where: { quizId: id, submittedAt: { not: null } },
      include: { user: { select: { fullName: true, employeeId: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    return rows.map((a) => ({
      id: a.id, employee: a.user.fullName, employeeId: a.user.employeeId, number: a.number, score: a.score, passed: a.passed,
      secondsTaken: Math.round((a.submittedAt!.getTime() - a.startedAt.getTime()) / 1000), submittedAt: a.submittedAt,
      answers: (a.snapshot as any[]).map((s) => ({ question: s.text, given: (a.answers as any)?.[s.id] ?? null, correct: s.correctAnswer })),
    }));
  }

  private validateQuestion(q: QuestionDto) {
    if (!q.type || !q.text || !q.options || !q.correctAnswer) throw new BadRequestException('type, text, options and correctAnswer are required');
    if (q.type === 'MCQ' && q.options.length < 2) throw new BadRequestException('MCQ needs at least 2 options');
    if (!q.options.includes(q.correctAnswer)) throw new BadRequestException('correctAnswer must be one of the options');
  }

  // ================= Employee =================

  @Roles('EMPLOYEE')
  @Post('quizzes/module/:moduleId/start')
  async start(@CurrentUser() u: any, @Param('moduleId') moduleId: string) {
    const rows = await this.progress.forUser(u.id);
    const row = rows.find((r) => r.moduleId === moduleId);
    if (!row) throw new ForbiddenException('This training is not assigned to you');
    if (!row.materialsComplete) throw new ForbiddenException('Complete all required materials first');
    const quiz = await this.prisma.quiz.findUnique({ where: { moduleId }, include: { questions: { orderBy: { position: 'asc' } } } });
    if (!quiz || quiz.status !== 'PUBLISHED') throw new NotFoundException('No quiz is available for this module');
    if (row.quizStatus === 'PASSED') throw new BadRequestException('You have already passed this quiz');

    // Resume an open attempt; auto-close one that ran out of time.
    const open = await this.prisma.quizAttempt.findFirst({ where: { quizId: quiz.id, userId: u.id, submittedAt: null } });
    if (open) {
      if (this.expired(open.startedAt, quiz.timeLimitMin)) await this.finalize(open.id, quiz.passMark, {});
      else return this.present(open, quiz.timeLimitMin);
    }
    const used = await this.prisma.quizAttempt.count({ where: { quizId: quiz.id, userId: u.id } });
    if (used >= quiz.maxAttempts) throw new ForbiddenException('No attempts left');

    let qs = quiz.randomizeQuestions ? shuffle(quiz.questions) : quiz.questions;
    const snapshot = qs.map((q) => ({
      id: q.id, type: q.type, text: q.text, explanation: q.explanation, correctAnswer: q.correctAnswer,
      options: quiz.randomizeAnswers && q.type === 'MCQ' ? shuffle(q.options as string[]) : (q.options as string[]),
    }));
    const attempt = await this.prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: u.id, number: used + 1, snapshot } });
    return this.present(attempt, quiz.timeLimitMin);
  }

  @Roles('EMPLOYEE')
  @Post('attempts/:id/submit')
  async submit(@CurrentUser() u: any, @Param('id') id: string, @Body() dto: SubmitDto) {
    const attempt = await this.prisma.quizAttempt.findUnique({ where: { id }, include: { quiz: true } });
    if (!attempt || attempt.userId !== u.id) throw new NotFoundException();
    if (attempt.submittedAt) throw new BadRequestException('Already submitted');
    // Late answers are discarded (30s grace for network latency).
    const late = this.expired(attempt.startedAt, attempt.quiz.timeLimitMin, GRACE_MS);
    return this.finalize(id, attempt.quiz.passMark, late ? {} : dto.answers, u.id);
  }

  // ---- helpers ----
  private expired(start: Date, limitMin: number | null, grace = 0) {
    return !!limitMin && Date.now() > start.getTime() + limitMin * 60_000 + grace;
  }

  private present(attempt: any, timeLimitMin: number | null) {
    return {
      attemptId: attempt.id, number: attempt.number, startedAt: attempt.startedAt, timeLimitMin,
      // correct answers and explanations never leave the server before submission
      questions: (attempt.snapshot as any[]).map((q) => ({ id: q.id, type: q.type, text: q.text, options: q.options })),
    };
  }

  private async finalize(attemptId: string, passMark: number, answers: Record<string, string>, userId?: string) {
    const attempt = await this.prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { quiz: true } });
    const snap = attempt.snapshot as any[];
    const correct = snap.filter((q) => answers[q.id] === q.correctAnswer).length;
    const score = snap.length ? Math.round((correct / snap.length) * 100) : 0;
    const passed = score >= passMark;
    await this.prisma.quizAttempt.update({ where: { id: attemptId }, data: { submittedAt: new Date(), score, passed, answers } });
    await this.audit.log(userId ?? attempt.userId, 'SUBMIT_QUIZ', 'QuizAttempt', attemptId, { score, passed });
    const show = attempt.quiz.showAnswers;
    return {
      score, passed, correct, total: snap.length, passMark,
      attemptNumber: attempt.number, maxAttempts: attempt.quiz.maxAttempts,
      review: snap.map((q) => ({
        question: q.text, yourAnswer: answers[q.id] ?? null, isCorrect: answers[q.id] === q.correctAnswer,
        ...(show ? { correctAnswer: q.correctAnswer, explanation: q.explanation } : {}),
      })),
    };
  }
}
