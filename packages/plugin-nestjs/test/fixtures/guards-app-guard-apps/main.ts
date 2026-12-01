import { Module, forwardRef } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthModule } from "./auth.js";
import { MetricsController, UsersController } from "./controllers.js";

@Module({ controllers: [UsersController] })
export class UsersModule {}

@Module({ imports: [forwardRef(() => AuthModule), UsersModule] })
export class AppModule {}

// A second app, without `AuthModule`: its routes answer anyone.
@Module({ controllers: [MetricsController] })
export class MetricsModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

export async function metrics(): Promise<void> {
  const app = await NestFactory.create(MetricsModule);
  await app.listen(3001);
}
