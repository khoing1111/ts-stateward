import { Module } from "@nestjs/common";
import { NestFactory, RouterModule } from "@nestjs/core";
import { FilesController, MembersModule } from "./members.js";

@Module({
  imports: [MembersModule, RouterModule.register([{ path: "orgs/:orgId", module: MembersModule }])],
  controllers: [FilesController],
})
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
