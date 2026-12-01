import { DataSource } from "typeorm";
import { User } from "./user.js";

export const dataSource = new DataSource({
  type: "postgres",
  entities: [User],
  migrations: ["dist/migrations/*.js"],
});
