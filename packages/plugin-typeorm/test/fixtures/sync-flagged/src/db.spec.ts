import { DataSource } from "typeorm";

export const e2eDataSource = new DataSource({ type: "postgres", synchronize: true });
