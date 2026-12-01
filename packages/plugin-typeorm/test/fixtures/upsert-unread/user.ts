import { Column, Entity, PrimaryGeneratedColumn, Unique } from "typeorm";

@Entity({ name: "users" })
@Unique(["tenantId", "email"])
export class User {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  email!: string;

  @Column({ name: "tenant_id", type: "text" })
  tenantId!: string;

  @Column({ name: "org_id", type: "int" })
  orgId!: number;

  @Column({ type: "int" })
  balance!: number;
}
