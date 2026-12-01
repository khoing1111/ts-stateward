import { Inject, Injectable, Module, OnModuleInit, Scope } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";

/** The ownership pack's marker: state kept on purpose. */
type Owned<T = unknown> = T & { readonly "__guarantee:owned"?: true };

const LIMITS = { max: 10 };

@Injectable()
export class Store {
  save(row: string) {
    return row;
  }
}

@Injectable()
export class Clean {
  private client: string | undefined;
  private readonly cache: Owned<Map<string, string>> = new Map();

  constructor(private readonly store: Store) {}

  onModuleInit() {
    this.client = "connected";
  }

  run(id: string) {
    // A call on an injected dependency: its state is its own.
    this.store.save(id);
    // A collection stated `Owned`: a cache kept on purpose.
    this.cache.set(id, id);
    // Local values only.
    const list: string[] = [];
    list.push(id);
    return { client: this.client, list, max: LIMITS.max };
  }
}

@Injectable({ scope: Scope.REQUEST })
export class PerRequest {
  private user = "";

  set(user: string) {
    this.user = user;
    return this.user;
  }
}

@Injectable({ scope: Scope.TRANSIENT })
export class PerConsumer {
  private calls = 0;

  call() {
    this.calls++;
    return this.calls;
  }
}

@Injectable()
export class TenantContext {
  constructor(@Inject(REQUEST) readonly request: unknown) {}
}

@Injectable()
export class ThroughRequest implements OnModuleInit {
  private last = "";

  constructor(readonly tenant: TenantContext) {}

  onModuleInit() {
    this.last = "";
  }

  run(value: string) {
    this.last = value;
    return this.last;
  }
}

@Module({ providers: [Store, Clean, PerRequest, PerConsumer, TenantContext, ThroughRequest] })
export class AppModule {}
