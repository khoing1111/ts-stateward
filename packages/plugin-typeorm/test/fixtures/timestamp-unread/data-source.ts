import { DataSource } from "typeorm";
import type { DataSourceOptions } from "typeorm";
import { Event } from "./event.js";

declare const options: DataSourceOptions;

export const dataSource = new DataSource({ ...options, entities: [Event] });
