import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

/**
 * Runs before interceptors (including multer), so session validity is checked
 * before the request body is buffered into memory for file uploads.
 * Controllers still revalidate via requirePrincipal before finalize/download send.
 */
@Injectable()
export class RequireSchoolSessionGuard implements CanActivate {
  constructor(@Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.sessions) {
      throw new UnauthorizedException({ code: 'SESSION_GUARD_UNAVAILABLE' });
    }
    const req = context.switchToHttp().getRequest<Request>();
    const forwarded = req.headers['x-forwarded-host'];
    const forwardedHost = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    await this.sessions.requirePrincipal(req, forwardedHost);
    return true;
  }
}
