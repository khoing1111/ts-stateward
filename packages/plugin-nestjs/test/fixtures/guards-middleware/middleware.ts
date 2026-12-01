// Probe: nest-probe/src/audit-beliefs.ts (NestJS 12.5.1): a middleware that sets `req.user`,
// applied with `consumer.apply(…).forRoutes("me")`, on a route with no guard: `GET /me` returned
// the user.
import { Injectable, NestMiddleware } from "@nestjs/common";

@Injectable()
export class SessionMiddleware implements NestMiddleware {
  use(req: { user?: unknown }, _res: unknown, next: () => void): void {
    req.user = { id: 7 };
    next();
  }
}
