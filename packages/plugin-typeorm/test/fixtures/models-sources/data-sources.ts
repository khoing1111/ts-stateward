import { DataSource } from "typeorm";
import { Event, Log } from "./entities.js";

// One driver per data source: `Event` is stored in PostgreSQL, `Log` in MySQL.
export const main = new DataSource({ type: "postgres", entities: [Event] });
export const logs = new DataSource({ type: "mysql", entities: [Log] });
