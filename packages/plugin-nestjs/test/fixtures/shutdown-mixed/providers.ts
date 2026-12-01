import { Injectable, Module, OnModuleDestroy } from "@nestjs/common";

@Injectable()
export class Pool implements OnModuleDestroy {
  onModuleDestroy() {
    console.log("closing the pool");
  }
}

@Module({ providers: [Pool] })
export class AppModule {}

@Module({})
export class WorkerModule {}
