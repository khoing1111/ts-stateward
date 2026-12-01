// NestJS 6: the docs stateward cites start at NestJS 7, so whether a microservice serves HTTP is
// not assumed.
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Module({})
class WorkerModule {}

export async function worker(): Promise<void> {
  const service = await NestFactory.createMicroservice(WorkerModule);
  await service.listen();
}
