import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { ProgressService } from '../shared/progress.service';

@ApiTags('reports')
@ApiBearerAuth()
@Roles('TEAM_LEADER')
@Controller('reports')
export class ReportsController {
  constructor(private prisma: PrismaService, private progress: ProgressService) {}

  private async rows(q: { jobRoleId?: string; departmentId?: string; status?: string }) {
    const where: any = { role: 'EMPLOYEE', status: 'ACTIVE' };
    if (q.jobRoleId) where.jobRoleId = q.jobRoleId;
    if (q.departmentId) where.departmentId = q.departmentId;
    const users = await this.prisma.user.findMany({ where, include: { jobRole: true, department: true }, orderBy: { fullName: 'asc' } });
    const now = Date.now();
    const out = [];
    for (const u of users) {
      const mods = await this.progress.forUser(u.id);
      const s = this.progress.summarize(mods);
      const overdue = mods.filter((m) => m.status !== 'COMPLETED' && m.dueDate && m.dueDate.getTime() < now).length;
      const failed = mods.filter((m) => m.status === 'FAILED').length;
      out.push({
        id: u.id, fullName: u.fullName, employeeId: u.employeeId, jobRole: u.jobRole?.name ?? '', department: u.department?.name ?? '',
        assigned: s.total, completed: s.completed, inProgress: s.inProgress, notStarted: s.pending,
        failed, overdue, averageScore: s.averageScore, completionPercent: s.completionPercent,
      });
    }
    if (q.status === 'overdue') return out.filter((r) => r.overdue > 0);
    if (q.status === 'failed') return out.filter((r) => r.failed > 0);
    if (q.status === 'not-started') return out.filter((r) => r.assigned > 0 && r.notStarted === r.assigned);
    if (q.status === 'pending') return out.filter((r) => r.completed < r.assigned);
    return out;
  }

  @Get('summary')
  async summary() {
    const [employees, active, programs, modules, attempts, rows] = await Promise.all([
      this.prisma.user.count({ where: { role: 'EMPLOYEE' } }),
      this.prisma.user.count({ where: { role: 'EMPLOYEE', status: 'ACTIVE' } }),
      this.prisma.trainingProgram.count(),
      this.prisma.trainingModule.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.quizAttempt.aggregate({ _avg: { score: true }, where: { submittedAt: { not: null } } }),
      this.rows({}),
    ]);
    const assigned = rows.reduce((a, r) => a + r.assigned, 0);
    const completed = rows.reduce((a, r) => a + r.completed, 0);
    const pendingApproval = await this.prisma.user.count({ where: { status: 'PENDING' } });
    return {
      employees, active, pendingApproval, programs, modules,
      completedTraining: completed, pendingTraining: assigned - completed,
      averageQuizScore: attempts._avg.score !== null ? Math.round(attempts._avg.score) : null,
    };
  }

  @Get('employees')
  employees(@Query() q: any) { return this.rows(q); }

  @Get('employees.csv')
  @Header('Content-Type', 'text/csv')
  @Header('Content-Disposition', 'attachment; filename="training-report.csv"')
  async csv(@Query() q: any) {
    const rows = await this.rows(q);
    const cols = ['fullName', 'employeeId', 'jobRole', 'department', 'assigned', 'completed', 'inProgress', 'notStarted', 'failed', 'overdue', 'averageScore', 'completionPercent'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [cols.join(','), ...rows.map((r: any) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  }
}
