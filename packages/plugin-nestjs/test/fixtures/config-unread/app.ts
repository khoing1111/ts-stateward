import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

@Module({ imports: [ConfigModule.forRoot({ validate: (raw) => ({ PORT: String(raw.PORT) }) })] })
export class AppModule {}
