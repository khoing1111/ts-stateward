import { Body, Controller, Injectable, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Column, Entity, MongoEntityManager, MongoRepository, ObjectIdColumn, Repository } from "typeorm";
import type { ObjectId } from "typeorm";

@Entity()
export class AuditEvent {
  @ObjectIdColumn()
  id!: ObjectId;

  @Column()
  action!: string;
}

@Entity()
export class Note {
  @Column()
  text!: string;
}

// A project repository on MongoDB: `save` comes from `Repository`, but runs no SQL.
export class AuditRepository extends MongoRepository<AuditEvent> {}

@Injectable()
export class AuditService {
  constructor(
    private readonly events: MongoRepository<AuditEvent>,
    private readonly audit: AuditRepository,
    private readonly mongo: MongoEntityManager,
    private readonly notes: Repository<Note>,
  ) {}

  record(action: string) {
    return this.events.save({ action });
  }

  recordOwn(action: string) {
    return this.audit.save({ action });
  }

  recordWithManager(action: string) {
    return this.mongo.save(AuditEvent, { action });
  }

  note(text: string) {
    return this.notes.save({ text });
  }
}

@Controller("audit")
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Post()
  record(@Body("action") action: string) {
    return this.service.record(action);
  }

  @Post("own")
  recordOwn(@Body("action") action: string) {
    return this.service.recordOwn(action);
  }

  @Post("manager")
  recordWithManager(@Body("action") action: string) {
    return this.service.recordWithManager(action);
  }

  @Post("notes")
  note(@Body("text") text: string) {
    return this.service.note(text);
  }
}

@Module({ controllers: [AuditController], providers: [AuditService] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
