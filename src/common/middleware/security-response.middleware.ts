import { NextFunction, Request, Response } from 'express';

/**
 * API responses can contain monitoring and audit data. Prevent browsers and
 * intermediary caches from retaining them, including authentication errors
 * and token-bearing login responses.
 */
export function securityResponseMiddleware(
  _request: Request,
  response: Response,
  next: NextFunction,
) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Pragma', 'no-cache');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}
