import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
