import { TypeOrmModule } from "@nestjs/typeorm";

const options = { type: "postgres" as const, synchronize: true };

export const imports = [
  TypeOrmModule.forRoot(options),
  TypeOrmModule.forRootAsync({ useFactory: () => ({ type: "postgres", synchronize: true }) }),
  TypeOrmModule.forRootAsync({
    useFactory: async () => {
      await Promise.resolve();
      return { type: "postgres", synchronize: true };
    },
  }),
];
