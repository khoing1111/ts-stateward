// Probe: `nest3-scope.ts` (NestJS 12.5.1, @nestjs/passport 12.0.2,
// @nestjs/schedule 12.0.4): each class names the probe's case.
import { Inject, Injectable, Module, OnModuleInit, Scope } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";
import { PassportStrategy } from "@nestjs/passport";
import { Cron } from "@nestjs/schedule";

class Strategy {
  constructor(..._options: unknown[]) {}
}

@Injectable()
export class TenantContext {
  constructor(@Inject(REQUEST) readonly request: unknown) {}
}

@Injectable({ scope: Scope.REQUEST })
export class ExplicitRequest {}

@Injectable({ scope: Scope.REQUEST, durable: true })
export class Durable {}

@Injectable()
export class UsersService {
  constructor(readonly tenant: TenantContext) {}
}

// "strategy through UsersService -> TenantContext": Unknown authentication strategy.
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  constructor(readonly users: UsersService) {
    super();
  }

  validate() {
    return { id: 1 };
  }
}

// `Ticker.tick` never ran.
@Injectable()
export class Ticker {
  constructor(readonly users: UsersService) {}

  @Cron("*/5 * * * * *")
  tick() {
    return this.users;
  }
}

// `HookedExplicit.onModuleInit` never ran.
@Injectable()
export class HookedExplicit implements OnModuleInit {
  constructor(readonly explicit: ExplicitRequest) {}

  onModuleInit() {
    return this.explicit;
  }
}

// `HookedDurable.onModuleInit` never ran.
@Injectable()
export class HookedDurable implements OnModuleInit {
  constructor(readonly durable: Durable) {}

  onModuleInit() {
    return this.durable;
  }
}

// "Token: request-scoped": `{ provide: TOKEN, useClass: TenantContext }`.
@Injectable()
export class HookedToken implements OnModuleInit {
  constructor(@Inject("TENANT") readonly tenant: unknown) {}

  onModuleInit() {
    return this.tenant;
  }
}

@Injectable()
export class HookedFactory implements OnModuleInit {
  constructor(@Inject("CONTEXT_FACTORY") readonly context: unknown) {}

  onModuleInit() {
    return this.context;
  }
}

@Injectable({ scope: Scope.DEFAULT })
export class Declared {
  constructor(readonly users: UsersService) {}
}

@Injectable()
export class Mailer implements OnModuleInit {
  constructor(@Inject("MAILER_TRANSPORT") readonly transport: unknown) {}

  onModuleInit() {
    return this.transport;
  }
}

@Module({
  providers: [
    TenantContext,
    ExplicitRequest,
    Durable,
    UsersService,
    JwtStrategy,
    Ticker,
    HookedExplicit,
    HookedDurable,
    HookedToken,
    HookedFactory,
    Declared,
    Mailer,
    { provide: "TENANT", useClass: TenantContext },
    { provide: "CONTEXT_FACTORY", useFactory: (request: unknown) => request, inject: [REQUEST] },
  ],
})
export class AppModule {}
