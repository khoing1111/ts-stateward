// The part of @nestjs/typeorm 11 the fixture uses.
import type { DataSourceOptions, EntityTarget } from "typeorm";

export type TypeOrmModuleOptions = Partial<DataSourceOptions>;

export interface TypeOrmModuleAsyncOptions {
  name?: string;
  useFactory?: (...args: never[]) => TypeOrmModuleOptions | Promise<TypeOrmModuleOptions>;
  inject?: unknown[];
}

export declare class TypeOrmModule {
  static forRoot(options?: TypeOrmModuleOptions): object;
  static forRootAsync(options: TypeOrmModuleAsyncOptions): object;
  static forFeature(entities?: EntityTarget<unknown>[], dataSource?: string): object;
}

export declare function InjectRepository(
  entity: EntityTarget<unknown>,
  dataSource?: string,
): ParameterDecorator;
