import { DataSource } from "typeorm";
import { Account } from "./account.js";

// TypeORM 1.1.3 `SelectQueryBuilder.js:2614-2620`: with `undefined: "ignore"` an `undefined`
// value is skipped again (probe on PostgreSQL 16, 2026-11-21: every row).
// The installed 0.3.17 types do not have the option, so the options are held in a `const`.
const options = {
  type: "postgres",
  entities: [Account],
  invalidWhereValuesBehavior: { undefined: "ignore" },
} as const;

export const dataSource = new DataSource(options);
