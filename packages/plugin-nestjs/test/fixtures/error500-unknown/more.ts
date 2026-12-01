// Routes whose answer to an error is not read: an interceptor that calls `catchError`, a route
// declared in a base class, and an `@Sse` route.
import {
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  NestInterceptor,
  Sse,
  UseInterceptors,
} from "@nestjs/common";
import { Observable, catchError, of, throwError } from "rxjs";

export class ArchiveError extends Error {}

@Injectable()
export class MapErrorsInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(catchError((error: unknown) => throwError(() => error)));
  }
}

export abstract class ReadController {
  @Get(":id")
  find() {
    throw new ArchiveError("archived");
  }
}

@Controller("archive")
export class ArchiveController extends ReadController {
  @Get()
  @UseInterceptors(MapErrorsInterceptor)
  list() {
    throw new ArchiveError("archived");
  }

  @Sse("events")
  events(): Observable<{ data: string }> {
    return of({ data: "ready" });
  }
}

@Module({ controllers: [ArchiveController] })
export class ArchiveModule {}
