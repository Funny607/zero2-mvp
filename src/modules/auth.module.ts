import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { getJwtExpiresIn, getJwtSecret } from '../common/config/security.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { IDENTITY_PROVIDER } from './auth/identity-provider';
import { LocalPasswordIdentityProvider } from './auth/local-password-identity.provider';

@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: getJwtSecret(),
      signOptions: { algorithm: 'HS256', expiresIn: getJwtExpiresIn() },
      verifyOptions: { algorithms: ['HS256'] },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    LocalPasswordIdentityProvider,
    {
      provide: IDENTITY_PROVIDER,
      useExisting: LocalPasswordIdentityProvider,
    },
  ],
  exports: [JwtModule, AuthService],
})
export class AuthModule {}
