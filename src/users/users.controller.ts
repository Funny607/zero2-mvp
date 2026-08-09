import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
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
  CreateUserDto,
  ResetUserPasswordDto,
  UpdateUserDto,
  UserListQueryDto,
} from './users.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@RequirePermissions(Permission.USER_MANAGE)
@Controller({ path: 'users', version: API_VERSIONS })
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: UserListQueryDto) {
    return this.users.list(query);
  }

  @Post()
  create(@Body() body: CreateUserDto, @Req() request: any) {
    return this.users.create(body, request.user);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserDto,
    @Req() request: any,
  ) {
    return this.users.update(id, body, request.user);
  }

  @Post(':id/deactivate')
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: any,
  ) {
    return this.users.deactivate(id, request.user);
  }

  @Post(':id/activate')
  activate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: any,
  ) {
    return this.users.activate(id, request.user);
  }

  @Post(':id/reset-password')
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResetUserPasswordDto,
    @Req() request: any,
  ) {
    return this.users.resetPassword(id, body, request.user);
  }
}
