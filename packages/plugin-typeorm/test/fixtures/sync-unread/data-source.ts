import { DataSource, DataSourceOptions } from "typeorm";
import { TypeOrmModule } from "@nestjs/typeorm";

declare function loadOptions(): DataSourceOptions;
declare const base: { type: "postgres" };

export function connect(sync: boolean) {
  return new DataSource({ type: "postgres", synchronize: sync });
}

export const loaded = new DataSource(loadOptions());

export const spread = new DataSource({ ...base });

class TypeOrmConfig {}

export const imports = [TypeOrmModule.forRootAsync({ useClass: TypeOrmConfig })];

export function connectWith(synchronize: boolean) {
  return new DataSource({ type: "postgres", synchronize });
}
