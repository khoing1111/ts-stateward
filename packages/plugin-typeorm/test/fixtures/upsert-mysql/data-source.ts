import { DataSource } from "typeorm";
import { User } from "./user.js";

// MySQL's `ON DUPLICATE KEY UPDATE` has no conflict target: PostgreSQL's 42P10 and 42703 do not apply.
export const dataSource = new DataSource({ type: "mysql", entities: [User] });
