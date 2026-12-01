// Passport writes the user to `request.account` (`PassportModule.register({ property })`): a
// handler that reads `request.user` reads a property nothing sets for that reason alone.
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { PassportModule } from "@nestjs/passport";
import { HealthController } from "./health.controller.js";
import { UsersController } from "./users.controller.js";

@Module({
  imports: [PassportModule.register({ property: "account" })],
  controllers: [UsersController, HealthController],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
