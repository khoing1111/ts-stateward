import { Module } from "@nestjs/common";
import { NestFactory, RouterModule } from "@nestjs/core";
import type { Routes } from "@nestjs/core";
import { FilesController, MembersModule } from "./members.js";

function routes(): Routes {
  return [{ path: "orgs/:orgId", module: MembersModule }];
}

@Module({
  imports: [MembersModule, RouterModule.register(routes())],
  controllers: [FilesController],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
