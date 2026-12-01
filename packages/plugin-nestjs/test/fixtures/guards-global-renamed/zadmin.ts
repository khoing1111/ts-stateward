import { NestFactory } from "@nestjs/core";
import { AppModule } from "./main.js";

// The same module served a second time without the global guard: its routes answer anyone.
export async function admin(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3001);
}
