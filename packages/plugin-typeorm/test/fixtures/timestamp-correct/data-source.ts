import { DataSource } from "typeorm";
import { Event } from "./event.js";

export const dataSource = new DataSource({ type: "postgres", entities: [Event] });
