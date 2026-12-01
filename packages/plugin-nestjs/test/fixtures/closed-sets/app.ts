import { Body, Controller, Module, Post, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IsEnum, IsIn } from "class-validator";

export enum Color {
  Red = "red",
  Blue = "blue",
}

const KINDS = ["bug", "task"] as const;

function sizes(): string[] {
  return ["s", "m"];
}

export class CreateIssueDto {
  @IsIn(["draft", "paid"])
  status!: string;

  @IsIn(KINDS)
  kind!: string;

  @IsEnum(Color)
  color!: string;

  @IsIn([1, 2, 3])
  priority!: number;

  @IsIn(["open", "closed"])
  state!: "open" | "closed";

  @IsIn(["low", "high", "urgent"])
  level!: "low" | "high";

  @IsIn(sizes())
  size!: string;
}

@Controller("issues")
export class IssuesController {
  @Post()
  create(@Body() body: CreateIssueDto) {
    return body;
  }
}

@Module({ controllers: [IssuesController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.listen(3000);
}
