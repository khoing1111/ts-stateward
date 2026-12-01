import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";

const PIPE_OPTIONS = { transform: true, whitelist: true };

export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe(PIPE_OPTIONS));
}
