import { Body, Controller, Get, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { CurrentUser, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { AuditService } from '../shared/audit.service';
import { AssignmentsService } from '../shared/assignments.service';
import { ProgressService } from '../shared/progress.service';

class UpdateUserDto {
  @IsOptional() @IsEnum(['PENDING', 'ACTIVE', 'DEACTIVATED']) status?: 'PENDING' | 'ACTIVE' | 'DEACTIVATED';
  @IsOptional() @IsUUID() jobRoleId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
}

const publicUser = {
  id: true, fullName: true, email: true, employeeId: true, role: true, status: true,
  jobRole: true, department: true, createdAt: true,
};

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private assignments: AssignmentsService,
    private progress: ProgressService,
  ) {}

  @Get('me')
  me(@CurrentUser() u: any) {
    return this.prisma.user.findUnique({ where: { id: u.id }, select: publicUser });
  }

  @Roles('TEAM_LEADER')
  @Get()
  async list(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('jobRoleId') jobRoleId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('page') page = '1',
  ) {
    const where: any = { role: 'EMPLOYEE' };
    if (status) where.status = status;
    if (jobRoleId) where.jobRoleId = jobRoleId;
    if (departmentId) where.departmentId = departmentId;
    if (search) {
      where.OR = ['fullName', 'email', 'employeeId'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } }));
    }
    const take = 25;
    const skip = (Math.max(1, parseInt(page) || 1) - 1) * take;
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: publicUser, orderBy: { createdAt: 'desc' }, take, skip }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, pageSize: take };
  }

  @Roles('TEAM_LEADER')
  @Get(':id')
  async detail(@Param('id') id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: publicUser });
    if (!user) throw new NotFoundException();
    const modules = await this.progress.forUser(id);
    const attempts = await this.prisma.quizAttempt.findMany({
      where: { userId: id, submittedAt: { not: null } },
      include: { quiz: { include: { module: { select: { title: true } } } } },
      orderBy: { submittedAt: 'desc' },
    });
    return {
      user,
      summary: this.progress.summarize(modules),
      modules,
      attempts: attempts.map((a) => ({
        id: a.id, module: a.quiz.module.title, number: a.number, score: a.score, passed: a.passed, submittedAt: a.submittedAt,
      })),
    };
  }

  @Roles('TEAM_LEADER')
  @Patch(':id')
  async update(@CurrentUser() actor: any, @Param('id') id: string, @Body() dto: UpdateUserDto) {
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before || before.role !== 'EMPLOYEE') throw new NotFoundException();
    const user = await this.prisma.user.update({ where: { id }, data: dto, select: publicUser });
    // Approving or re-roling an employee gives them the role-based training they should see.
    if (user.status === 'ACTIVE') await this.assignments.syncUser(id);
    await this.audit.log(actor.id, 'UPDATE_USER', 'User', id, { from: { status: before.status, jobRoleId: before.jobRoleId }, to: dto });
    return user;
  }
}
