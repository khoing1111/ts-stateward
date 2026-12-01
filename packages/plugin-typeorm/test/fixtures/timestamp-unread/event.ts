import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";
import type { ColumnOptions } from "typeorm";

function timeOptions(): ColumnOptions {
  return { type: "timestamp" };
}

const kind = process.env.TIME_TYPE === "local" ? "timestamp" : "timestamptz";

@Entity({ name: "event" })
export class Event {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column(timeOptions())
  startsAt!: Date;

  @Column({ type: kind })
  endsAt!: Date;

  @CreateDateColumn()
  createdAt!: Date;
}
