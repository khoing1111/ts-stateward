import { DataSource } from "typeorm";
import { Audit } from "./audit.js";

export const appDataSource = new DataSource({ type: "postgres", entities: [Audit] });
