import type { INestApplication } from "@nestjs/common";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./main.js";

function writeDocument(app: INestApplication): void {
  void app;
}

function useSwagger(app: INestApplication): void {
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  writeDocument(app);
}

// immich server/src/bin/sync-open-api.ts:10: a preview app runs no provider and serves nothing.
export async function sync(): Promise<void> {
  const app = await NestFactory.create(AppModule, { preview: true });
  useSwagger(app);
  await app.close();
}
