import { DataSource, MongoRepository, Repository } from "typeorm";
import { Doc, Event } from "./entities.js";

export const ds = new DataSource({ type: "postgres", entities: [Event] });
export const mongo = new DataSource({ type: "mongodb", entities: [Doc] });

// `this` in a custom repository reads the entity from the class it extends.
export class EventRepository extends Repository<Event> {
  byName(name: string) {
    return this.upsert({ name }, ["name"]);
  }
}

// `extend` gives `Repository<Event> & { … }`: the entity is read from the intersection.
export const Events = ds.getRepository(Event).extend({});

export function viaExtend(name: string) {
  return Events.upsert({ name }, ["name"]);
}

// MongoDB code, through `this` and a manager of a MongoDB data source: no SQL rule.
export class DocRepository extends MongoRepository<Doc> {
  async bump(code?: string) {
    const one = await this.findOneBy({ code });
    if (one) {
      one.count += 1;
      await this.save(one);
    }
    await this.upsert({ code: "a" }, ["code"]);
  }
}

export function viaMongoManager(code?: string) {
  return mongo.manager.findBy(Doc, { code });
}
