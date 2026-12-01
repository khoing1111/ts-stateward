import { Column, Entity, ObjectIdColumn, PrimaryGeneratedColumn, Unique } from "typeorm";

@Entity({ name: "events" })
@Unique(["code"])
export class Event {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  code!: string;

  @Column({ type: "text" })
  name!: string;
}

@Entity()
export class Doc {
  @ObjectIdColumn()
  id!: string;

  @Column()
  code?: string;

  @Column()
  count!: number;
}
