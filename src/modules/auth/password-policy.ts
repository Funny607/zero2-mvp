import { BadRequestException } from '@nestjs/common';

export const LOCAL_PASSWORD_MIN_LENGTH = 12;
export const LOCAL_PASSWORD_MAX_LENGTH = 128;
export const LOCAL_PASSWORD_PATTERN =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9])[\s\S]{12,128}$/;

export const LOCAL_PASSWORD_POLICY_MESSAGE =
  'Password must be 12 to 128 characters and include uppercase, lowercase, number, and symbol characters';

export function assertLocalPasswordPolicy(password: string) {
  if (!LOCAL_PASSWORD_PATTERN.test(password)) {
    throw new BadRequestException(LOCAL_PASSWORD_POLICY_MESSAGE);
  }
}
