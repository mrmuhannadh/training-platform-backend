import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../shared/prisma.service';
import { AuditService } from '../shared/audit.service';
import { LoginDto, RegisterDto } from './auth.dto';

const ACCESS_TTL = 15 * 60;
const REFRESH_TTL = 7 * 24 * 60 * 60;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private audit: AuditService) {}

  private hash(t: string) {
    return createHash('sha256').update(t).digest('hex');
  }

  private async issue(user: { id: string; role: string }) {
    const payload = { sub: user.id, role: user.role };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: process.env.JWT_ACCESS_SECRET || 'dev-access',
      expiresIn: ACCESS_TTL,
    });
    const refreshToken = await this.jwt.signAsync(
      { ...payload, jti: randomUUID() },
      { secret: process.env.JWT_REFRESH_SECRET || 'dev-refresh', expiresIn: REFRESH_TTL },
    );
    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: this.hash(refreshToken), expiresAt: new Date(Date.now() + REFRESH_TTL * 1000) },
    });
    return { accessToken, refreshToken };
  }

  async register(dto: RegisterDto) {
    if (dto.password !== dto.confirmPassword) throw new BadRequestException('Passwords do not match');
    const exists = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email.toLowerCase() }, { employeeId: dto.employeeId }] },
    });
    if (exists) throw new ConflictException('Email or employee ID already registered');
    // Always an EMPLOYEE, always PENDING. The requested job role is confirmed by a Team Leader.
    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName,
        email: dto.email.toLowerCase(),
        employeeId: dto.employeeId,
        passwordHash: await bcrypt.hash(dto.password, 10),
        jobRoleId: dto.jobRoleId,
        departmentId: dto.departmentId,
      },
    });
    await this.audit.log(user.id, 'REGISTER', 'User', user.id);
    return { message: 'Registered. A Team Leader must approve your account before you can sign in.' };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status === 'PENDING') throw new ForbiddenException('Your account is awaiting approval');
    if (user.status === 'DEACTIVATED') throw new ForbiddenException('Your account is deactivated');
    return { ...(await this.issue(user)), user: { id: user.id, fullName: user.fullName, role: user.role } };
  }

  async refresh(refreshToken: string) {
    let payload: any;
    try {
      payload = await this.jwt.verifyAsync(refreshToken, { secret: process.env.JWT_REFRESH_SECRET || 'dev-refresh' });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.hash(refreshToken) } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      // Reuse of a rotated token: revoke every live token for that user.
      if (stored?.revokedAt) {
        await this.prisma.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      throw new UnauthorizedException('Invalid refresh token');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException();
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    return this.issue(user);
  }

  async logout(refreshToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hash(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}
