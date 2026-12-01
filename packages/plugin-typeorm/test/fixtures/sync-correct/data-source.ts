import { DataSource } from "typeorm";
import { TypeOrmModule } from "@nestjs/typeorm";

export const dataSource = new DataSource({
  type: "postgres",
  synchronize: false,
  migrations: ["dist/migrations/*.js"],
});

export const other = new DataSource({ type: "postgres" });

export const imports = [
  TypeOrmModule.forRoot({ type: "postgres", synchronize: false }),
  TypeOrmModule.forRootAsync({ useFactory: () => ({ type: "postgres" }) }),
];

const synchronize = false;

export const shorthand = new DataSource({ type: "postgres", synchronize });
