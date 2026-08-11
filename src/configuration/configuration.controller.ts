import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  ConfiguredSubjectQueryDto,
  ConfigurationVersionQueryDto,
  CreateConfigurationProfileDto,
  CreateConfigurationVersionDto,
  FilterDefinitionInputDto,
  ImportConfigurationDocumentDto,
  PatchFilterDefinitionDto,
  RollbackConfigurationDto,
} from './configuration.dto';
import { ConfigurationService } from './configuration.service';

@ApiTags('configuration')
@ApiBearerAuth()
@RequirePermissions(Permission.CONFIG_READ)
@Controller({ path: 'configurations', version: API_VERSIONS })
export class ConfigurationController {
  constructor(private readonly configurations: ConfigurationService) {}

  @Get()
  list() {
    return this.configurations.listProfiles();
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post('profiles')
  createProfile(@Body() body: CreateConfigurationProfileDto, @Req() request: any) {
    return this.configurations.createProfile(body, request.user);
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Delete('profiles/:profileKey')
  deleteProfile(
    @Param('profileKey') profileKey: string,
    @Req() request: any,
  ) {
    return this.configurations.deleteProfile(profileKey, request.user);
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post('import')
  import(@Body() body: ImportConfigurationDocumentDto, @Req() request: any) {
    return this.configurations.importDocument(body, request.user);
  }

  @Get(':profileKey')
  getProfile(@Param('profileKey') profileKey: string) {
    return this.configurations.getProfile(profileKey);
  }

  @Get(':profileKey/filter-contract')
  getFilterContract(@Param('profileKey') profileKey: string) {
    return this.configurations.getFilterContract(profileKey);
  }

  @Get(':profileKey/export')
  export(
    @Param('profileKey') profileKey: string,
    @Query() query: ConfigurationVersionQueryDto,
  ) {
    return this.configurations.exportDocument(profileKey, query.version);
  }

  @Get(':profileKey/versions/:versionNumber')
  getVersion(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
  ) {
    return this.configurations.getVersion(profileKey, versionNumber);
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post(':profileKey/versions')
  createVersion(
    @Param('profileKey') profileKey: string,
    @Body() body: CreateConfigurationVersionDto,
    @Req() request: any,
  ) {
    return this.configurations.createVersion(profileKey, body, request.user);
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post(':profileKey/versions/:versionNumber/validate')
  validate(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
    @Req() request: any,
  ) {
    return this.configurations.validateVersion(
      profileKey,
      versionNumber,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post(':profileKey/versions/:versionNumber/activate')
  activate(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
    @Req() request: any,
  ) {
    return this.configurations.activateVersion(
      profileKey,
      versionNumber,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post(':profileKey/rollback')
  rollback(
    @Param('profileKey') profileKey: string,
    @Body() body: RollbackConfigurationDto,
    @Req() request: any,
  ) {
    return this.configurations.rollback(
      profileKey,
      body.versionNumber,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Post(':profileKey/versions/:versionNumber/filters')
  createFilter(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
    @Body() body: FilterDefinitionInputDto,
    @Req() request: any,
  ) {
    return this.configurations.createFilter(
      profileKey,
      versionNumber,
      body,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Patch(':profileKey/versions/:versionNumber/filters/:filterKey')
  updateFilter(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
    @Param('filterKey') filterKey: string,
    @Body() body: PatchFilterDefinitionDto,
    @Req() request: any,
  ) {
    return this.configurations.updateFilter(
      profileKey,
      versionNumber,
      filterKey,
      body,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_MANAGE)
  @Delete(':profileKey/versions/:versionNumber/filters/:filterKey')
  deleteFilter(
    @Param('profileKey') profileKey: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
    @Param('filterKey') filterKey: string,
    @Req() request: any,
  ) {
    return this.configurations.deleteFilter(
      profileKey,
      versionNumber,
      filterKey,
      request.user,
    );
  }

  @RequirePermissions(Permission.CONFIG_READ, Permission.SUBJECT_READ)
  @Post(':profileKey/query/subjects')
  @HttpCode(HttpStatus.OK)
  querySubjects(
    @Param('profileKey') profileKey: string,
    @Body() body: ConfiguredSubjectQueryDto,
  ) {
    return this.configurations.querySubjects(profileKey, body);
  }
}
