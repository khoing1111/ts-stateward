import { DataSource } from "typeorm";
import { Label, Profile, Tag, User } from "./user.js";
import { Init1700000000000 } from "./migrations/1700000000000-init.js";

export const dataSource = new DataSource({
  type: "postgres",
  entities: [User, Profile, Tag, Label],
  migrations: [Init1700000000000],
});
