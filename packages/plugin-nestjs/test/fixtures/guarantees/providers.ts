import { Inject, Injectable, Module, OnModuleInit, Scope } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";
import { Subject } from "rxjs";
import { JwtStrategy } from "./auth.js";
import { UsersController } from "./users.controller.js";

// `singleton`: holds (no request-scoped dependency), broken (a request-scoped chain), and not
// proven (a class from a package whose provider scope is not readable).
@Injectable({ scope: Scope.DEFAULT })
export class Clock {
  now(): number {
    return Date.now();
  }
}

@Injectable()
export class TenantContext {
  constructor(@Inject(REQUEST) readonly request: unknown) {}
}

@Injectable()
export class Warmer implements OnModuleInit {
  constructor(readonly tenant: TenantContext) {}

  onModuleInit(): void {
    console.log(this.tenant);
  }
}

@Injectable({ scope: Scope.DEFAULT })
export class Events {
  constructor(readonly bus: Subject<string>) {}
}

@Module({
  controllers: [UsersController],
  providers: [Clock, TenantContext, Warmer, Events, JwtStrategy],
})
export class AppModule {}
