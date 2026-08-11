import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '../common/auth/permission';
import { API_VERSIONS } from '../common/constants/api-version.constants';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ConfigureClinicalOneCredentialsDto } from '../common/dto/clinical-one-credentials.dto';
import { ClinicalOneCredentialService } from './clinical-one-credential.service';

@ApiTags('clinical-one-credentials')
@ApiBearerAuth()
@RequirePermissions(Permission.CONFIG_MANAGE)
@Controller({
  path: 'sync/clinical-one/credentials',
  version: API_VERSIONS,
})
export class ClinicalOneCredentialController {
  constructor(private readonly credentials: ClinicalOneCredentialService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status() {
    return this.credentials.status();
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  configure(
    @Body() body: ConfigureClinicalOneCredentialsDto,
    @Req() request: any,
  ) {
    return this.credentials.configure(body, request.user);
  }

  @Post('discover')
  @Header('Cache-Control', 'no-store')
  discover(@Req() request: any) {
    return this.credentials.discover(request.user);
  }

  @Delete()
  @Header('Cache-Control', 'no-store')
  clear(@Req() request: any) {
    return this.credentials.clear(request.user);
  }
}
