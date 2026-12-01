import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService, registerAs } from "@nestjs/config";

export type Env = { PORT: number; HOST: string };
export function validate(raw: Record<string, unknown>): Env {
  return { PORT: Number(raw["PORT"]), HOST: String(raw["HOST"]) };
}
const extra = registerAs("db", () => ({ url: process.env.DB_URL }));

@Injectable()
export class S {
  constructor(private readonly config: ConfigService) {}
  dynamic(name: string) { return this.config.get<number>(name); }
  def() { const port: string = this.config.get("PORT", "3000"); return port; }
}
@Module({ imports: [ConfigModule.forRoot({ validate, load: [extra, () => ({ EXTRA: "x" })] })], providers: [S] })
export class AppModule {}
