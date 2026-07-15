import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRoleName } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { SubjectsService } from './subjects.service';

@Controller('subjects')
export class SubjectsController {
  constructor(private readonly subjectsService: SubjectsService) {}

  @Get()
  list(@Query() query: any) {
    return this.subjectsService.list(query);
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.subjectsService.detail(id);
  }

  @Roles(UserRoleName.ADMIN, UserRoleName.NCC_MONITOR)
  @Patch(':id/manual-fields')
  updateManual(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.subjectsService.updateManualFields(id, body, req.user);
  }

  @Roles(UserRoleName.ADMIN, UserRoleName.NCC_MONITOR)
  @Post(':id/field-overrides')
  override(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.subjectsService.createOverride(id, body, req.user);
  }

  @Roles(UserRoleName.ADMIN, UserRoleName.NCC_MONITOR)
  @Patch(':id/hidden')
  hidden(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.subjectsService.setHidden(id, body, req.user);
  }

  @Get(':id/audit')
  audit(@Param('id') id: string) {
    return this.subjectsService.audit(id);
  }
}
