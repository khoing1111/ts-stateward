import { DataSource } from "typeorm";

// TypeORM's documentation of `synchronize`: "don't use this in production - otherwise you can lose
// production data". Probe (TypeORM 0.3.17, PostgreSQL 16): a column the entity no longer declared
// was dropped on start with its data.
export const dataSource = new DataSource({ type: "postgres", synchronize: true });

const synchronize = true;

export const shorthand = new DataSource({ type: "postgres", synchronize });
