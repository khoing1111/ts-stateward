import { DataSource } from "typeorm";
import { Account } from "./account.js";

// `invalidWhereValuesBehavior` is new in 0.3.27; the installed 0.3.17 types do not have it, so the
// options are held in a `const` (no excess-property check).
const options = {
  type: "postgres",
  entities: [Account],
  invalidWhereValuesBehavior: { undefined: "throw", null: "ignore" },
} as const;

export const dataSource = new DataSource(options);
