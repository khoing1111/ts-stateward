import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from "typeorm";

@Entity({ name: "account" })
@Unique(["tenantId", "name"])
export class Account {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "tenant_id", type: "text" })
  tenantId!: string;

  @Column({ name: "name", type: "text" })
  name!: string;

  @Column({ name: "email", type: "text", unique: true })
  email!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
