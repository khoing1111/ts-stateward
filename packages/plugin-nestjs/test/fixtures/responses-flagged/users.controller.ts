// Probe: `nest3-responses.ts`; each case names the probe's route.
import {
  CallHandler,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NestInterceptor,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import { map, Observable } from "rxjs";
import { AccountsService, User } from "./user.js";

declare const raw: any;

@Injectable()
export class Envelope implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data: unknown) => ({ data })));
  }
}

@UseInterceptors(ClassSerializerInterceptor)
@Controller("users")
export class UsersController {
  constructor(private readonly accounts: AccountsService) {}

  // /u/spread → the password is sent.
  @Get("spread")
  spread() {
    const user = new User();
    return { ...user };
  }

  // /u/assign
  @Get("assign")
  assign() {
    return Object.assign({}, new User());
  }

  // /u/json
  @Get("json")
  json() {
    const user = new User();
    return JSON.parse(JSON.stringify(user)) as unknown;
  }

  // /u/clone
  @Get("clone")
  clone() {
    return structuredClone(new User());
  }

  @Get("held")
  held() {
    const copy = { ...new User(), extra: 1 };
    return copy;
  }

  // /u/res → `res.json(user)` skips the interceptor.
  @Get("res")
  res(@Res() res: { json(body: unknown): void }) {
    res.json(new User());
  }

  @Get("account")
  account() {
    return this.accounts.withToken();
  }

  // /u/envelope: an interceptor that maps to `any`.
  @UseInterceptors(Envelope)
  @Get("envelope")
  envelope() {
    return new User();
  }

  @Get("raw")
  untyped() {
    return raw;
  }

  // /u/a and /u/b → 204 with no body.
  @Delete("a")
  @HttpCode(204)
  remove() {
    return { removed: 1 };
  }

  @Delete("b")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeB(): Promise<User> {
    return new User();
  }
}

// /plain → with no `ClassSerializerInterceptor` the password is sent.
@Controller("plain")
export class PlainController {
  @Get()
  get() {
    return new User();
  }
}
