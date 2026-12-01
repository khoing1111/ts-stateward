import { DataSource } from "typeorm";
import { Account } from "./account.js";

// From 1.0 each `invalidWhereValuesBehavior` setting defaults to `throw`.
export const dataSource = new DataSource({ type: "postgres", entities: [Account] });
