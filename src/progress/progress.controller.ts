import { Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { ProgressService } from '../shared/progress.service';
import { AuditService } from '../shared/audit.service';

@ApiTags('me')
@ApiBearerAuth()
@Roles('EMPLOYEE')
@Controller('me')
export class ProgressController {
  constructor(private prisma: PrismaService, private progress: ProgressService, private audit: AuditService) {}

  @Get('training')
  async training(@CurrentUser() u: any) {
    const modules = await this.progress.forUser(u.id);
    return { summary: this.progress.summarize(modules), modules };
  }

  @Get('training/:moduleId')
  async moduleDetail(@CurrentUser() u: any, @Param('moduleId') moduleId: string) {
    const rows = await this.progress.forUser(u.id);
    const row = rows.find((r) => r.moduleId === moduleId);
    if (!row) throw new ForbiddenException('This training is not assigned to you');
    const [materials, done, quiz] = await Promise.all([
      this.prisma.material.findMany({
        where: { moduleId }, orderBy: { sequence: 'asc' },
        select: { id: true, title: true, type: true, content: true, videoUrl: true, fileName: true, mandatory: true, version: true },
      }),
      this.prisma.materialProgress.findMany({ where: { userId: u.id } }),
      this.prisma.quiz.findUnique({ where: { moduleId }, include: { _count: { select: { questions: true } } } }),
    ]);
    return {
      ...row,
      materials: materials.map((m) => ({
        ...m,
        hasFile: !!m.fileName,
        completed: done.some((p) => p.materialId === m.id && p.materialVersion === m.version),
      })),
      quiz: quiz && quiz.status === 'PUBLISHED'
        ? { questionCount: quiz._count.questions, passMark: quiz.passMark, timeLimitMin: quiz.timeLimitMin, maxAttempts: quiz.maxAttempts, available: row.materialsComplete }
        : null,
    };
  }

  @Post('materials/:id/complete')
  async complete(@CurrentUser() u: any, @Param('id') id: string) {
    const m = await this.prisma.material.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    const a = await this.prisma.assignment.findUnique({ where: { userId_moduleId: { userId: u.id, moduleId: m.moduleId } } });
    if (!a) throw new ForbiddenException('This training is not assigned to you');
    await this.prisma.materialProgress.upsert({
      where: { userId_materialId: { userId: u.id, materialId: id } },
      update: { materialVersion: m.version, completedAt: new Date() },
      create: { userId: u.id, materialId: id, materialVersion: m.version },
    });
    await this.audit.log(u.id, 'COMPLETE_MATERIAL', 'Material', id);
    return { ok: true };
  }
}
