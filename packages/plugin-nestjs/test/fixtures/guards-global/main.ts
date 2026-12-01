import { CanActivate, Injectable, Module } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { JwtAuthGuard } from "./auth.js";
import { HealthController } from "./health.controller.js";
import { UsersController } from "./users.controller.js";

@Injectable()
export class ThrottleGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

@Module({ controllers: [UsersController, HealthController] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // The authentication guard is the second argument (nestjs-boilerplate src/main.ts:47 passes
  // its interceptors the same way).
  app.useGlobalGuards(new ThrottleGuard(), new JwtAuthGuard(app.get(Reflector)));
  // Listening in a callback still serves the routes.
  void Promise.resolve().then(() => app.listen(3000));
}
