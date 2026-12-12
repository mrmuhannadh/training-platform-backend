import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';
import { Public, Roles } from '../common/decorators';
import { PrismaService } from '../shared/prisma.service';

class NameDto {
  @IsString() @MinLength(2) name: string;
}

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(private prisma: PrismaService) {}

  // Public: needed on the registration form.
  @Public() @Get('job-roles') jobRoles() { return this.prisma.jobRole.findMany({ orderBy: { name: 'asc' } }); }
  @Public() @Get('departments') departments() { return this.prisma.department.findMany({ orderBy: { name: 'asc' } }); }

  @Roles('TEAM_LEADER') @Post('job-roles') addRole(@Body() d: NameDto) { return this.prisma.jobRole.create({ data: { name: d.name } }); }
  @Roles('TEAM_LEADER') @Post('departments') addDept(@Body() d: NameDto) { return this.prisma.department.create({ data: { name: d.name } }); }
}
