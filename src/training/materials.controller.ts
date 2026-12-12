import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname, resolve } from 'path';
import { promises as fs } from 'fs';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';
import { AuditService } from '../shared/audit.service';
import { ExtractionService } from './extraction.service';
import { MaterialDto } from './training.dto';

const ALLOWED: Record<string, string> = {
  '.pdf': 'PDF', '.doc': 'DOCX', '.docx': 'DOCX', '.ppt': 'PPTX', '.pptx': 'PPTX',
  '.png': 'IMAGE', '.jpg': 'IMAGE', '.jpeg': 'IMAGE', '.gif': 'IMAGE', '.webp': 'IMAGE',
  '.mp4': 'VIDEO', '.webm': 'VIDEO', '.mov': 'VIDEO',
};

const upload = FileInterceptor('file', {
  storage: diskStorage({
    destination: './storage',
    filename: (_req, file, cb) => cb(null, randomUUID() + extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    ALLOWED[extname(file.originalname).toLowerCase()] ? cb(null, true) : cb(new BadRequestException('File type not allowed') as any, false),
});

@ApiTags('materials')
@ApiBearerAuth()
@Controller()
export class MaterialsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private extraction: ExtractionService) {}

  @Roles('TEAM_LEADER')
  @Post('modules/:moduleId/materials')
  @UseInterceptors(upload)
  async create(@CurrentUser() u: any, @Param('moduleId') moduleId: string, @Body() dto: MaterialDto, @UploadedFile() file?: Express.Multer.File) {
    if (!dto.title) throw new BadRequestException('Title is required');
    const type = file ? ALLOWED[extname(file.originalname).toLowerCase()] : dto.type;
    if (!type || !['PDF', 'DOCX', 'PPTX', 'TEXT', 'IMAGE', 'VIDEO', 'LINK'].includes(type)) throw new BadRequestException('Unknown material type');
    if (!file && type === 'TEXT' && !dto.content) throw new BadRequestException('Add some content');
    if (!file && ['VIDEO', 'LINK'].includes(type) && !dto.videoUrl) throw new BadRequestException('Add a link');

    const count = await this.prisma.material.count({ where: { moduleId } });
    const m = await this.prisma.material.create({
      data: {
        moduleId, title: dto.title, type: type as any, content: dto.content, videoUrl: dto.videoUrl,
        sequence: dto.sequence ?? count + 1, mandatory: dto.mandatory ?? true,
        fileName: file?.originalname, filePath: file?.path,
        extractedText: file ? await this.extraction.extract(file.path, type) : null,
      },
    });
    await this.audit.log(u.id, 'UPLOAD_MATERIAL', 'Material', m.id, { title: m.title, type });
    return { id: m.id, title: m.title, textExtracted: !!m.extractedText || type === 'TEXT' };
  }

  /** New version when the file or content changes. requireRetake=false keeps existing completions valid. */
  @Roles('TEAM_LEADER')
  @Patch('materials/:id')
  @UseInterceptors(upload)
  async update(@CurrentUser() u: any, @Param('id') id: string, @Body() dto: MaterialDto, @UploadedFile() file?: Express.Multer.File) {
    const old = await this.prisma.material.findUnique({ where: { id } });
    if (!old) throw new NotFoundException();
    const data: any = {};
    for (const k of ['title', 'content', 'videoUrl', 'sequence', 'mandatory'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    const contentChanged = !!file || (dto.content !== undefined && dto.content !== old.content) || (dto.videoUrl !== undefined && dto.videoUrl !== old.videoUrl);
    if (file) {
      const type = ALLOWED[extname(file.originalname).toLowerCase()];
      Object.assign(data, { type, fileName: file.originalname, filePath: file.path, extractedText: await this.extraction.extract(file.path, type) });
      if (old.filePath) await fs.unlink(old.filePath).catch(() => undefined);
    }
    if (contentChanged) data.version = old.version + 1;
    const m = await this.prisma.material.update({ where: { id }, data });
    if (contentChanged && !dto.requireRetake) {
      await this.prisma.materialProgress.updateMany({ where: { materialId: id }, data: { materialVersion: m.version } });
    }
    await this.audit.log(u.id, 'UPDATE_MATERIAL', 'Material', id, { version: m.version, requireRetake: !!dto.requireRetake });
    return { id: m.id, version: m.version };
  }

  @Roles('TEAM_LEADER')
  @Delete('materials/:id')
  async remove(@CurrentUser() u: any, @Param('id') id: string) {
    const m = await this.prisma.material.delete({ where: { id } });
    if (m.filePath) await fs.unlink(m.filePath).catch(() => undefined);
    await this.audit.log(u.id, 'DELETE_MATERIAL', 'Material', id);
    return { ok: true };
  }

  // Private files: only Team Leaders, or employees assigned to the module.
  @Get('materials/:id/file')
  async file(@CurrentUser() u: any, @Param('id') id: string, @Res() res: Response) {
    const m = await this.prisma.material.findUnique({ where: { id }, include: { module: true } });
    if (!m || !m.filePath) throw new NotFoundException();
    if (u.role !== 'TEAM_LEADER') {
      const a = await this.prisma.assignment.findUnique({ where: { userId_moduleId: { userId: u.id, moduleId: m.moduleId } } });
      if (!a || m.module.status !== 'PUBLISHED') throw new ForbiddenException();
    }
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(m.fileName || 'file')}"`);
    return res.sendFile(resolve(m.filePath));
  }
}
