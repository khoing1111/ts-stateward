import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "events" })
export class Event {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  code!: string;

  @CreateDateColumn()
  createdAt!: Date;
}

@Entity({ name: "logs" })
export class Log {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  code!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
