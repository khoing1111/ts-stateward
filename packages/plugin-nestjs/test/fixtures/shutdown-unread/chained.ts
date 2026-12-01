import { NestFactory } from "@nestjs/core";
import { AppModule } from "./providers.js";

void NestFactory.create(AppModule).then((app) => app.listen(3000));
