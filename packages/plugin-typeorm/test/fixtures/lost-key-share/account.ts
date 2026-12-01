import { Column, Entity, PrimaryGeneratedColumn, VersionColumn } from "typeorm";
import type { LastWriteWins } from "./last-write-wins.js";

@Entity({ name: "accounts" })
export class Account {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  name!: string;

  @Column({ type: "int" })
  balance!: number;

  @Column({ type: "int" })
  visits!: number;

  @Column({ type: "text", array: true })
  tags!: string[];
}

@Entity({ name: "articles" })
export class Article implements LastWriteWins<"viewCount"> {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "int" })
  viewCount!: number;

  @Column({ type: "int" })
  likes!: number;
}

@Entity({ name: "orders" })
export class Order {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "int" })
  total!: number;

  @VersionColumn()
  version!: number;
}
