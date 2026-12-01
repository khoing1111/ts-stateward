import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import type { LocalTimestamp } from "./local-timestamp.js";

@Entity({ name: "event" })
export class Event {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "starts_at", type: "timestamptz" })
  startsAt!: Date;

  @Column("timestamp with time zone", { name: "ends_at", nullable: true })
  endsAt!: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz" })
  updatedAt!: Date;

  @DeleteDateColumn({ type: "timestamptz" })
  deletedAt!: Date | null;

  @Column({ name: "day", type: "date" })
  day!: string;

  // nestjs-boilerplate src/users/infrastructure/persistence/relational/entities/user.entity.ts:29:
  // `type: String` is `character varying`.
  @Column({ type: String, nullable: true })
  note!: string | null;

  // vendure packages/core/src/entity/customer/customer.entity.ts:58: an embedded entity, whose
  // own columns are read where they are declared.
  @Column(() => Period)
  period!: Period;
}

export class Period {
  @Column({ type: "timestamptz" })
  from!: Date;
}

// Local time stated in the type: written in full, or listed in the project's marker.
@Entity({ name: "shift" })
export class Shift implements LocalTimestamp<"startsAt" | "endsAt"> {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "starts_at", type: "timestamp" })
  startsAt!: Date;

  @Column({ name: "ends_at", type: "timestamp" })
  endsAt!: Date;

  @Column({ name: "opens_at", type: "timestamp without time zone" })
  opensAt!: Date;
}
