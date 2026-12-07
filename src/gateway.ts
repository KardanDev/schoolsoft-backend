import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export function gateway(key: string | undefined): RequestHandler {
  const expected = key ? Buffer.from(key) : undefined;
  return (request, response, next) => {
    response.setHeader('Cache-Control', 'private, no-store');
    if (
      expected &&
      request.path !== '/health/live' &&
      request.path !== '/health/ready'
    ) {
      const provided = Buffer.from(request.get('x-schoolsoft-gateway') ?? '');
      if (
        provided.length !== expected.length ||
        !timingSafeEqual(provided, expected)
      ) {
        response.status(401).json({ message: 'Unauthorized' });
        return;
      }
    }
    next();
  };
}
