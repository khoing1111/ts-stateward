// The part of @nestjs/typeorm 11 the fixture uses.
import type { DataSourceOptions } from "typeorm";

export type TypeOrmModuleOptions = Partial<DataSourceOptions>;

export interface TypeOrmModuleAsyncOptions {
  useFactory?: (...args: never[]) => TypeOrmModuleOptions | Promise<TypeOrmModuleOptions>;
  useClass?: new () => unknown;
  inject?: unknown[];
}

export declare class TypeOrmModule {
  static forRoot(options?: TypeOrmModuleOptions): object;
  static forRootAsync(options: TypeOrmModuleAsyncOptions): object;
}
