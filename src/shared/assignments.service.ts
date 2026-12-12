import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Role-based assignment. Rows are only ever added here, never removed, so changing a
 * module's roles (or an employee's role) never erases anyone's training history.
 */
@Injectable()
export class AssignmentsService {
  constructor(private prisma: PrismaService) {}

  async syncModule(moduleId: string) {
    const m = await this.prisma.trainingModule.findUnique({ where: { id: moduleId }, include: { roles: true } });
    if (!m || m.status !== 'PUBLISHED') return 0;
    const where: any = { role: 'EMPLOYEE', status: 'ACTIVE' };
    if (!m.allRoles) where.jobRoleId = { in: m.roles.map((r) => r.jobRoleId) };
    if (m.departmentId) where.departmentId = m.departmentId;
    const users = await this.prisma.user.findMany({ where, select: { id: true } });
    const res = await this.prisma.assignment.createMany({
      data: users.map((u) => ({ userId: u.id, moduleId })),
      skipDuplicates: true,
    });
    return res.count;
  }

  async syncUser(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!u || u.role !== 'EMPLOYEE' || u.status !== 'ACTIVE') return 0;
    const roleOr: any[] = [{ allRoles: true }];
    if (u.jobRoleId) roleOr.push({ roles: { some: { jobRoleId: u.jobRoleId } } });
    const deptOr: any[] = [{ departmentId: null }];
    if (u.departmentId) deptOr.push({ departmentId: u.departmentId });
    const modules = await this.prisma.trainingModule.findMany({
      where: { status: 'PUBLISHED', AND: [{ OR: roleOr }, { OR: deptOr }] },
      select: { id: true },
    });
    const res = await this.prisma.assignment.createMany({
      data: modules.map((m) => ({ userId, moduleId: m.id })),
      skipDuplicates: true,
    });
    return res.count;
  }
}
