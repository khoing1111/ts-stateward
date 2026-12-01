// Probe: `nest4-shutdown.ts` (NestJS 12.5.1): without `enableShutdownHooks()`, no hook ran on SIGTERM.
import { Injectable, Module, OnModuleDestroy } from "@nestjs/common";

@Injectable()
export class Pool implements OnModuleDestroy {
  onModuleDestroy() {
    console.log("closing the pool");
  }
}

@Injectable()
export class QueueConsumer implements OnModuleDestroy {
  onModuleDestroy() {
    console.log("draining the queue");
  }
}

/** Not a provider, a module or a controller: Nest never calls its hook. */
export class Plain {
  onModuleDestroy() {
    console.log("never called by Nest");
  }
}

@Module({ providers: [Pool, QueueConsumer] })
export class AppModule implements OnModuleDestroy {
  onModuleDestroy() {
    console.log("module closing");
  }
}
