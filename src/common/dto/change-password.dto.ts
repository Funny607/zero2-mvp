import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  LOCAL_PASSWORD_MAX_LENGTH,
  LOCAL_PASSWORD_MIN_LENGTH,
  LOCAL_PASSWORD_PATTERN,
  LOCAL_PASSWORD_POLICY_MESSAGE,
} from '../../modules/auth/password-policy';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(LOCAL_PASSWORD_MAX_LENGTH)
  currentPassword!: string;

  @IsString()
  @MinLength(LOCAL_PASSWORD_MIN_LENGTH)
  @MaxLength(LOCAL_PASSWORD_MAX_LENGTH)
  @Matches(LOCAL_PASSWORD_PATTERN, { message: LOCAL_PASSWORD_POLICY_MESSAGE })
  newPassword!: string;
}
