import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "audit" })
export class Audit {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "msg", type: "text" })
  msg!: string;
}
