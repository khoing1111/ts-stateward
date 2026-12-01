// Probe: `nest3-scope.ts` (NestJS 12.5.1): `Plain.onModuleInit`,
// `HookedTransient.onModuleInit` and `PlainTicker.tick` ran.
import { Inject, Injectable, Module, OnModuleInit, Scope } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { Interval } from "@nestjs/schedule";

class Strategy {
  constructor(..._options: unknown[]) {}
}

// A transient provider with no request-scoped dependency stays out of request scope (probe
// `nest3-scope.ts`); one that injects `REQUEST` makes its consumers request-scoped
// (`nest5-transient.ts`), which the guarantees fixture `review-scope` shows.
@Injectable({ scope: Scope.TRANSIENT })
export class Transient {
  readonly createdAt = Date.now();
}

@Injectable()
export class UsersService {
  constructor(readonly transient: Transient) {}
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  constructor(readonly users: UsersService) {
    super();
  }

  validate() {
    return { id: 1 };
  }
}

@Injectable()
export class Ticker {
  constructor(@Inject("CLOCK") readonly clock: unknown) {}

  @Interval(50)
  tick() {
    return this.clock;
  }
}

@Injectable({ scope: Scope.DEFAULT })
export class Plain implements OnModuleInit {
  onModuleInit() {
    return 1;
  }
}

/** Request-scoped by its own choice: not made so by a dependency. */
@Injectable({ scope: Scope.REQUEST })
export class PerRequest {
  constructor(readonly users: UsersService) {}
}

@Module({
  providers: [
    Transient,
    UsersService,
    JwtStrategy,
    Ticker,
    Plain,
    PerRequest,
    { provide: "CLOCK", useValue: { now: () => Date.now() } },
  ],
})
export class AppModule {}
