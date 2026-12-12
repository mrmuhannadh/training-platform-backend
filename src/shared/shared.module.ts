import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { AuditService } from './audit.service';
import { AssignmentsService } from './assignments.service';
import { ProgressService } from './progress.service';

@Global()
@Module({
  providers: [PrismaService, AuditService, AssignmentsService, ProgressService],
  exports: [PrismaService, AuditService, AssignmentsService, ProgressService],
})
export class SharedModule {}
