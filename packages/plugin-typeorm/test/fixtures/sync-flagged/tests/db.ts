import { DataSource } from "typeorm";

export const testsDataSource = new DataSource({ type: "postgres", synchronize: true });
