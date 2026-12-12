import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  log(userId: string | null, action: string, entity: string, entityId?: string, meta?: any) {
    return this.prisma.auditLog
      .create({ data: { userId, action, entity, entityId, meta } })
      .catch(() => undefined);
  }
}
