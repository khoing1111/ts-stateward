import { CreateDateColumn, DataSource, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "event" })
export class Event {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @CreateDateColumn()
  createdAt!: Date;
}

export const dataSource = new DataSource({ type: "mysql", entities: [Event] });
