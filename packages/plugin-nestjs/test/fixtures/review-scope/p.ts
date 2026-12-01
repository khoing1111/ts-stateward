import { forwardRef, Inject, Injectable, Module, OnModuleInit, Scope } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";
import { DataSource } from "typeorm";

@Injectable()
export class TenantContext { constructor(@Inject(REQUEST) readonly request: unknown) {} }
@Injectable({ scope: Scope.TRANSIENT })
export class PerUse { constructor(readonly tenant: TenantContext) {} }

@Injectable()
export class Base { constructor(readonly tenant: TenantContext) {} }
// 1. inherited constructor
@Injectable({ scope: Scope.DEFAULT })
export class Inherits extends Base {}

// 2. factory provider that injects REQUEST
@Injectable({ scope: Scope.DEFAULT })
export class UsesFactory { constructor(@Inject("TENANT") readonly tenant: string) {} }

// 3. property injection
@Injectable({ scope: Scope.DEFAULT })
export class ByProperty { @Inject(TenantContext) readonly tenant!: TenantContext; }

// 4. class token replaced with a request-scoped class
@Injectable()
export class Clock { now() { return 1; } }
@Injectable({ scope: Scope.REQUEST })
export class RequestClock extends Clock {}
@Injectable({ scope: Scope.DEFAULT })
export class UsesClock implements OnModuleInit { constructor(readonly clock: Clock) {} onModuleInit() {} }

// 5. forwardRef
@Injectable({ scope: Scope.DEFAULT })
export class Forward { constructor(@Inject(forwardRef(() => TenantContext)) readonly tenant: TenantContext) {} }

// 6. through a transient
@Injectable({ scope: Scope.DEFAULT })
export class ThroughTransient { constructor(readonly per: PerUse) {} }

// 7. useExisting
@Injectable({ scope: Scope.DEFAULT })
export class UsesAlias { constructor(@Inject("ALIAS") readonly tenant: TenantContext) {} }

// 8. TypeORM's DataSource, as the NestJS docs inject it
@Injectable({ scope: Scope.DEFAULT })
export class UsesDataSource { constructor(readonly dataSource: DataSource) {} }

// 9. factory with scope
@Injectable({ scope: Scope.DEFAULT })
export class UsesScoped { constructor(@Inject("SCOPED") readonly value: number) {} }

@Module({
  providers: [TenantContext, PerUse, Base, Inherits, UsesFactory, ByProperty, UsesClock, Forward, ThroughTransient, UsesAlias, UsesDataSource, UsesScoped,
    { provide: "TENANT", useFactory: (request: { tenant: string }) => request.tenant, inject: [REQUEST] },
    { provide: Clock, useClass: RequestClock },
    { provide: "ALIAS", useExisting: TenantContext },
    { provide: "SCOPED", scope: Scope.REQUEST, useFactory: () => Math.random() },
  ],
})
export class AppModule {}
