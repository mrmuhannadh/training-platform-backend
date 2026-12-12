import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

export type ModuleStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'QUIZ_PENDING' | 'FAILED' | 'COMPLETED';

@Injectable()
export class ProgressService {
  constructor(private prisma: PrismaService) {}

  /** Progress for every published module assigned to a user. */
  async forUser(userId: string) {
    const [assignments, progress, attempts] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { userId, module: { status: 'PUBLISHED' } },
        include: { module: { include: { materials: true, quiz: true, program: true } } },
        orderBy: [{ module: { program: { createdAt: 'asc' } } }, { module: { sequence: 'asc' } }],
      }),
      this.prisma.materialProgress.findMany({ where: { userId } }),
      this.prisma.quizAttempt.findMany({ where: { userId, submittedAt: { not: null } } }),
    ]);

    return assignments.map((a) => {
      const mats = a.module.materials;
      // A completion only counts while it matches the material's current version.
      const isDone = (id: string, version: number) =>
        progress.some((p) => p.materialId === id && p.materialVersion === version);
      const done = mats.filter((m) => isDone(m.id, m.version));
      const mandatory = mats.filter((m) => m.mandatory);
      const materialsComplete = mandatory.every((m) => isDone(m.id, m.version));

      const quiz = a.module.quizRequired && a.module.quiz?.status === 'PUBLISHED' ? a.module.quiz : null;
      const qa = quiz ? attempts.filter((t) => t.quizId === quiz.id) : [];
      const passed = qa.some((t) => t.passed);

      let status: ModuleStatus;
      if (materialsComplete && (!quiz || passed)) status = 'COMPLETED';
      else if (materialsComplete && quiz) status = qa.length > 0 ? 'FAILED' : 'QUIZ_PENDING';
      else if (done.length > 0) status = 'IN_PROGRESS';
      else status = 'NOT_STARTED';

      return {
        assignmentId: a.id,
        moduleId: a.moduleId,
        title: a.module.title,
        description: a.module.description,
        programTitle: a.module.program.title,
        estimatedMinutes: a.module.estimatedMinutes,
        dueDate: a.dueDate,
        materialsTotal: mats.length,
        materialsDone: done.length,
        materialsComplete,
        status,
        progress: status === 'COMPLETED' ? 100 : mats.length ? Math.round((done.length / mats.length) * 100) : 0,
        quizStatus: quiz ? (passed ? 'PASSED' : qa.length ? 'FAILED' : 'PENDING') : 'NONE',
        bestScore: qa.length ? Math.max(...qa.map((t) => t.score ?? 0)) : null,
        attemptsUsed: qa.length,
        maxAttempts: quiz?.maxAttempts ?? null,
      };
    });
  }

  summarize(rows: Awaited<ReturnType<ProgressService['forUser']>>) {
    const total = rows.length;
    const completed = rows.filter((r) => r.status === 'COMPLETED').length;
    const scores = rows.filter((r) => r.bestScore !== null).map((r) => r.bestScore as number);
    return {
      total,
      completed,
      inProgress: rows.filter((r) => ['IN_PROGRESS', 'QUIZ_PENDING', 'FAILED'].includes(r.status)).length,
      pending: rows.filter((r) => r.status === 'NOT_STARTED').length,
      averageScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      completionPercent: total ? Math.round((completed / total) * 100) : 0,
    };
  }
}
