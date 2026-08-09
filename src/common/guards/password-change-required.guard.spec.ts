import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PasswordChangeRequiredGuard } from './password-change-required.guard';

function context(mustChangePassword?: boolean): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => ({ user: { mustChangePassword } }) }),
  } as unknown as ExecutionContext;
}

describe('PasswordChangeRequiredGuard', () => {
  it('blocks normal operations until the required password change is completed', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    const guard = new PasswordChangeRequiredGuard(reflector as any);
    expect(() => guard.canActivate(context(true))).toThrow(ForbiddenException);
    expect(guard.canActivate(context(false))).toBe(true);
  });

  it('allows only explicitly marked authentication recovery operations', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(true) };
    const guard = new PasswordChangeRequiredGuard(reflector as any);
    expect(guard.canActivate(context(true))).toBe(true);
  });
});
