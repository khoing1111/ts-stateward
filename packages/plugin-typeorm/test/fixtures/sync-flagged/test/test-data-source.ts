import { DataSource } from "typeorm";

export const testDataSource = new DataSource({ type: "postgres", synchronize: true });
