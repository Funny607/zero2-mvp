import { UserRoleName } from '@prisma/client';

export const IDENTITY_PROVIDER = Symbol('IDENTITY_PROVIDER');

export type AuthenticatedIdentity = {
  id: string;
  email: string;
  name: string;
  role: UserRoleName;
  tokenVersion: number;
  mustChangePassword: boolean;
};

export interface IdentityProvider {
  authenticate(email: string, password: string): Promise<AuthenticatedIdentity | null>;
}
