import { UserRoleName } from '@prisma/client';

export type RequestUser = {
  id: string;
  email: string;
  name: string;
  role: UserRoleName;
  tokenVersion: number;
  mustChangePassword: boolean;
};
