import { Column, Entity, PrimaryGeneratedColumn, VersionColumn } from "typeorm";

@Entity({ name: "orders" })
export class Order {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "total", type: "int" })
  total!: number;

  @VersionColumn({ name: "row_version" })
  version!: number;
}

@Entity({ name: "notes" })
export class Note {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "body", type: "text" })
  body!: string;
}

export type OrderDto = { status: string; version: number };
export type StatusDto = { status: string };
