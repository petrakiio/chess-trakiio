import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from '../auth/auth.service';

type AuthenticatedRequest = Request & { userId?: string };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = await this.auth.verifyAccess(authorization.slice(7));
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    request.userId = payload.sub;
    return true;
  }
}
