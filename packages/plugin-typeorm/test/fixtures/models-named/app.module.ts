import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Event, Log, Tag } from "./entities.js";

// Review of 0039 (scratch p2): `Log` is stored in the `logs` connection, which lists its entities
// as paths; `Event` in the default one. `Tag` is not registered by name: the default connection
// lists it, but the `logs` one may hold it too, since its entities are paths.
export const imports = [
  TypeOrmModule.forRootAsync({
    useFactory: () => ({ type: "postgres", entities: [Event, Tag] }),
  }),
  TypeOrmModule.forRootAsync({
    name: "logs",
    useFactory: () => ({ type: "mysql", entities: [`${__dirname}/**/*.log.js`] }),
  }),
  TypeOrmModule.forFeature([Event]),
];

export class Service {
  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Log, "logs") private readonly logs: Repository<Log>,
  ) {}

  saveEvent(code: string) {
    return this.events.upsert({ code }, ["code"]);
  }

  saveLog(code: string) {
    return this.logs.upsert({ code }, ["code"]);
  }

  saveTag(tags: Repository<Tag>, code: string) {
    return tags.upsert({ code }, ["code"]);
  }
}

declare const __dirname: string;
