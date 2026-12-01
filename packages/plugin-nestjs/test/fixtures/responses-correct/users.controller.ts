// Probe: `nest3-responses.ts`; each case names the probe's route.
import {
  CallHandler,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  NestInterceptor,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import { map, Observable, tap } from "rxjs";
import { AccountsService, User } from "./user.js";

export type Envelope<T> = { data: T };

/** A declared return type that names no value through an alias: read from the type, not its text. */
type Done = Promise<void>;

@Injectable()
export class Wrap<T> implements NestInterceptor<T, Envelope<T>> {
  intercept(_: ExecutionContext, next: CallHandler<T>): Observable<Envelope<T>> {
    return next.handle().pipe(map((data) => ({ data })));
  }
}

@Injectable()
export class Logging implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(tap(() => undefined));
  }
}

@UseInterceptors(Logging)
@Controller("users")
export class UsersController {
  constructor(private readonly accounts: AccountsService) {}

  // /u/instance → no password.
  @Get("instance")
  instance() {
    return new User();
  }

  // /u/wrapper → no password.
  @Get("wrapper")
  wrapper() {
    return { data: [new User()], total: 1 };
  }

  // /u/passthrough → no password.
  @Get("passthrough")
  passthrough(@Res({ passthrough: true }) res: { status(code: number): void }) {
    res.status(200);
    return new User();
  }

  // /u/envelope: the global serializer still sees the instance inside the envelope.
  @UseInterceptors(Wrap)
  @Get("envelope")
  envelope() {
    return new User();
  }

  @Get("account")
  account() {
    return this.accounts.find(1);
  }

  @Delete("a")
  @HttpCode(204)
  remove(): void {
    console.log("removed");
  }

  @Delete("b")
  @HttpCode(204)
  async removeB() {
    await Promise.resolve();
  }

  @Delete("d")
  @HttpCode(204)
  async removeD(): Done {
    await Promise.resolve();
  }

  @Delete("c")
  @HttpCode(200)
  removeC() {
    return { removed: 1 };
  }
}
