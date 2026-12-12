import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { AuditService } from '../shared/audit.service';
import { AssignmentsService } from '../shared/assignments.service';
import { AssignDto, CreateModuleDto, CreateProgramDto, UpdateModuleDto } from './training.dto';

@ApiTags('training')
@ApiBearerAuth()
@Roles('TEAM_LEADER')
@Controller()
export class TrainingController {
  constructor(private prisma: PrismaService, private audit: AuditService, private assignments: AssignmentsService) {}

  // ---- programs ----
  @Get('programs')
  programs() {
    return this.prisma.trainingProgram.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        modules: {
          orderBy: { sequence: 'asc' },
          include: { roles: { include: { jobRole: true } }, _count: { select: { materials: true, assignments: true } } },
        },
      },
    });
  }

  @Post('programs')
  async createProgram(@CurrentUser() u: any, @Body() dto: CreateProgramDto) {
    const p = await this.prisma.trainingProgram.create({ data: { ...dto, status: 'PUBLISHED' } });
    await this.audit.log(u.id, 'CREATE_PROGRAM', 'TrainingProgram', p.id);
    return p;
  }

  @Delete('programs/:id')
  async deleteProgram(@CurrentUser() u: any, @Param('id') id: string) {
    await this.prisma.trainingProgram.delete({ where: { id } });
    await this.audit.log(u.id, 'DELETE_PROGRAM', 'TrainingProgram', id);
    return { ok: true };
  }

  // ---- modules ----
  @Get('modules/:id')
  async module(@Param('id') id: string) {
    const m = await this.prisma.trainingModule.findUnique({
      where: { id },
      include: {
        program: true,
        roles: { include: { jobRole: true } },
        materials: { orderBy: { sequence: 'asc' }, select: { id: true, title: true, type: true, content: true, fileName: true, videoUrl: true, sequence: true, mandatory: true, version: true, extractedText: false } },
        quiz: { include: { questions: { orderBy: { position: 'asc' } } } },
      },
    });
    if (!m) throw new NotFoundException();
    return m;
  }

  @Post('modules')
  async createModule(@CurrentUser() u: any, @Body() dto: CreateModuleDto) {
    const { roleIds = [], ...data } = dto;
    if (!data.allRoles && roleIds.length === 0) throw new BadRequestException('Choose at least one role, or assign to all employees');
    const m = await this.prisma.trainingModule.create({
      data: { ...data, roles: { create: roleIds.map((jobRoleId) => ({ jobRoleId })) } },
    });
    await this.audit.log(u.id, 'CREATE_MODULE', 'TrainingModule', m.id);
    return m;
  }

  @Patch('modules/:id')
  async updateModule(@CurrentUser() u: any, @Param('id') id: string, @Body() dto: UpdateModuleDto) {
    const { roleIds, ...data } = dto;
    const m = await this.prisma.$transaction(async (tx) => {
      if (roleIds) {
        await tx.moduleRole.deleteMany({ where: { moduleId: id } });
        await tx.moduleRole.createMany({ data: roleIds.map((jobRoleId) => ({ moduleId: id, jobRoleId })) });
      }
      return tx.trainingModule.update({ where: { id }, data });
    });
    // Adds assignments for newly targeted employees; existing assignments (and history) are kept.
    await this.assignments.syncModule(id);
    await this.audit.log(u.id, 'UPDATE_MODULE', 'TrainingModule', id, dto);
    return m;
  }

  @Post('modules/:id/publish')
  async publish(@CurrentUser() u: any, @Param('id') id: string) {
    await this.prisma.trainingModule.update({ where: { id }, data: { status: 'PUBLISHED' } });
    const assigned = await this.assignments.syncModule(id);
    await this.audit.log(u.id, 'PUBLISH_MODULE', 'TrainingModule', id, { assigned });
    return { ok: true, assigned };
  }

  @Post('modules/:id/archive')
  async archive(@CurrentUser() u: any, @Param('id') id: string) {
    await this.prisma.trainingModule.update({ where: { id }, data: { status: 'ARCHIVED' } });
    await this.audit.log(u.id, 'ARCHIVE_MODULE', 'TrainingModule', id);
    return { ok: true };
  }

  @Post('modules/:id/assign')
  async assignOne(@CurrentUser() u: any, @Param('id') id: string, @Body() dto: AssignDto) {
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    const a = await this.prisma.assignment.upsert({
      where: { userId_moduleId: { userId: dto.userId, moduleId: id } },
      update: { dueDate },
      create: { userId: dto.userId, moduleId: id, dueDate, source: 'INDIVIDUAL' },
    });
    await this.audit.log(u.id, 'ASSIGN_MODULE', 'Assignment', a.id, dto);
    return a;
  }
}
