import { Repository } from "typeorm";
import { Event, Log } from "./entities.js";

export function saveEvent(events: Repository<Event>, code: string) {
  return events.upsert({ code }, ["code"]);
}

export function saveLog(logs: Repository<Log>, code: string) {
  return logs.upsert({ code }, ["code"]);
}
