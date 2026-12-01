import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

// Probe (TypeORM 0.3.17, PostgreSQL 16): `2026-01-15T10:00:00Z` written with
// `TZ=Asia/Ho_Chi_Minh` was stored in a `timestamp` column as `2026-01-15 17:00:00`, and read
// back with `TZ=UTC` as `2026-01-15T17:00:00.000Z`: seven hours off. TypeORM 0.3.17 and 1.1.3
// created the date columns below, with no `type`, as `timestamp without time zone`.
@Entity({ name: "event" })
export class Event {
  // vendure packages/core/src/entity/administrator/administrator.entity.ts:25: `type: Date` is
  // `timestamp` on PostgreSQL.
  @Column({ type: Date, nullable: true })
  archivedAt!: Date | null;

  // vendure packages/core/src/entity/order/order.entity.ts:90: a `Date` property with no type
  // takes its type from the decorator metadata, `Date`.
  @Column({ nullable: true })
  placedAt?: Date;

  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "starts_at", type: "timestamp" })
  startsAt!: Date;

  @Column("timestamp", { name: "ends_at", nullable: true })
  endsAt!: Date | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @DeleteDateColumn({ type: "timestamp" })
  deletedAt!: Date | null;
}
