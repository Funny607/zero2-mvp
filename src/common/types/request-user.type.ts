import { UserRoleName } from '@prisma/client';

export type RequestUser = {
  id: string;
  email: string;
  role: UserRoleName;
};
