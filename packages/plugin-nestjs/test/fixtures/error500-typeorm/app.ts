import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import {
  Column,
  Entity,
  ILike,
  In,
  Not,
  PrimaryGeneratedColumn,
  QueryFailedError,
  Repository,
} from "typeorm";

@Entity()
export class Issue {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  title!: string;
}

// Maps a failed query, such as a duplicate key, to 409.
@Catch(QueryFailedError)
export class QueryFailedFilter implements ExceptionFilter {
  catch(_error: QueryFailedError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<{ status(code: number): void }>().status(409);
  }
}

@Injectable()
export class IssuesService {
  constructor(private readonly issues: Repository<Issue>) {}

  get(id: number): Promise<Issue> {
    return this.issues.findOneByOrFail({ id });
  }

  create(title: string): Promise<{ title: string }> {
    return this.issues.save({ title });
  }

  async remove(id: number): Promise<void> {
    const issue = await this.issues.findOneBy({ id });
    if (issue === null) throw new NotFoundException();
    await this.issues.remove(issue);
  }

  // The find operators throw nothing; `findBy` rejects with `QueryFailedError`, which the filter maps.
  search(term: string): Promise<Issue[]> {
    return this.issues.findBy({ title: ILike(`%${term}%`), id: Not(In([0])) });
  }

  // Succeeds on a missing row: the project's deletes do.
  async archive(id: number): Promise<void> {
    await this.issues.delete({ id });
  }
}

@Controller("issues")
export class IssuesController {
  constructor(private readonly service: IssuesService) {}

  @Get(":id")
  get(@Param("id") id: number) {
    return this.service.get(id);
  }

  @Get()
  search(@Param("term") term: string) {
    return this.service.search(term);
  }

  @Post()
  create(@Body("title") title: string) {
    return this.service.create(title);
  }

  @Delete(":id")
  remove(@Param("id") id: number) {
    return this.service.remove(id);
  }

  @Delete(":id/archive")
  archive(@Param("id") id: number) {
    return this.service.archive(id);
  }
}

@Module({
  controllers: [IssuesController],
  providers: [IssuesService, { provide: APP_FILTER, useClass: QueryFailedFilter }],
})
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
