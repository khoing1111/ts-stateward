import { Column, DataSource, Entity, PrimaryGeneratedColumn, Repository } from "typeorm";

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "text" })
  name!: string;
}

// `exist` is declared in the installed types, but the project declares TypeORM 1.x, which has
// no `exist`: what it runs is not assumed.
export class UsersService {
  constructor(
    private readonly ds: DataSource,
    private readonly users: Repository<User>,
  ) {}

  rename(id: number, name: string) {
    return this.ds.transaction(async (manager) => {
      await manager.update(User, { id }, { name });
      return this.users.exist({ where: { id } });
    });
  }
}
