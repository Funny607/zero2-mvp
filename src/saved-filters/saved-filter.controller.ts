import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ConfigurationService } from '../configuration/configuration.service';
import { buildSubjectCsv } from '../modules/subject-csv';
import {
  CreateSavedFilterDto,
  ExecuteSavedFilterDto,
  SavedFilterListQueryDto,
  SavedFilterRevisionDto,
  UpdateSavedFilterDto,
} from './saved-filter.dto';
import { SavedFilterService } from './saved-filter.service';

@ApiTags('saved-filters')
@ApiBearerAuth()
@RequirePermissions(
  Permission.SAVED_FILTER_READ,
  Permission.SUBJECT_READ,
  Permission.CONFIG_READ,
)
@Controller({ path: 'saved-filters', version: API_VERSIONS })
export class SavedFilterController {
  constructor(
    private readonly savedFilters: SavedFilterService,
    private readonly configurations: ConfigurationService,
  ) {}

  @Get('sidebar')
  async sidebar(@Query() query: SavedFilterListQueryDto, @Req() request: any) {
    const [contract, saved] = await Promise.all([
      this.configurations.getFilterContract(query.profileKey),
      this.savedFilters.list(query.profileKey, request.user),
    ]);
    return { contract, savedFilters: saved };
  }

  @Get()
  list(@Query() query: SavedFilterListQueryDto, @Req() request: any) {
    return this.savedFilters.list(query.profileKey, request.user);
  }

  @RequirePermissions(
    Permission.SAVED_FILTER_MANAGE,
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
  )
  @Post()
  create(@Body() body: CreateSavedFilterDto, @Req() request: any) {
    return this.savedFilters.create(body, request.user);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: any) {
    return this.savedFilters.get(id, request.user);
  }

  @RequirePermissions(
    Permission.SAVED_FILTER_MANAGE,
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
  )
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateSavedFilterDto,
    @Req() request: any,
  ) {
    return this.savedFilters.update(id, body, request.user);
  }

  @RequirePermissions(
    Permission.SAVED_FILTER_MANAGE,
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
  )
  @Post(':id/rebase')
  @HttpCode(HttpStatus.OK)
  rebase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SavedFilterRevisionDto,
    @Req() request: any,
  ) {
    return this.savedFilters.rebase(id, body.expectedRevision, request.user);
  }

  @Post(':id/query/subjects')
  @HttpCode(HttpStatus.OK)
  querySubjects(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExecuteSavedFilterDto,
    @Req() request: any,
  ) {
    return this.savedFilters.querySubjects(id, body, request.user);
  }

  @RequirePermissions(
    Permission.SAVED_FILTER_READ,
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
    Permission.EXPORT_READ,
  )
  @Get(':id/export/subjects')
  @ApiProduces('text/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="zero2-saved-filter-subjects.csv"',
  )
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async exportSubjects(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: any,
  ) {
    const rows = await this.savedFilters.exportSubjects(id, request.user);
    return buildSubjectCsv(rows as Array<Record<string, unknown>>);
  }

  @RequirePermissions(
    Permission.SAVED_FILTER_MANAGE,
    Permission.SUBJECT_READ,
    Permission.CONFIG_READ,
  )
  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SavedFilterRevisionDto,
    @Req() request: any,
  ) {
    return this.savedFilters.delete(id, query.expectedRevision, request.user);
  }
}
