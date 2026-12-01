import {
  Controller,
  Delete,
  HttpException,
  Injectable,
  Module,
  NotFoundException,
  Param,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { post } from "ledger-client";

export class IssueMissingError extends NotFoundException {}

const issues = new Map<string, string>();

@Injectable()
export class IssuesService {
  remove(id: string): void {
    if (!issues.has(id)) throw new IssueMissingError();
    issues.delete(id);
  }
}

@Controller("issues")
export class IssuesController {
  constructor(private readonly service: IssuesService) {}

  @Delete(":id")
  remove(@Param("id") id: string) {
    this.service.remove(id);
  }

  @Delete(":id/comments")
  clear(@Param("id") id: string) {
    if (!issues.has(id)) throw new NotFoundException();
    issues.delete(id);
  }

  @Delete(":id/labels")
  unlabel(@Param("id") id: string) {
    if (!issues.has(id)) throw new HttpException("gone", 404);
  }

  @Delete(":id/votes")
  unvote(@Param("id") id: string) {
    if (id === "") throw new HttpException("no id", 400);
    issues.delete(id);
  }

  @Delete(":id/watchers")
  unwatch(@Param("id") id: string, status: number) {
    if (id === "") throw new HttpException("no id", status);
  }

  @Delete(":id/ledger")
  async archive(@Param("id") id: string) {
    await post(id);
  }

  @Delete(":id/draft")
  discard(@Param("id") id: string) {
    issues.delete(id);
  }
}

@Module({ controllers: [IssuesController], providers: [IssuesService] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
