import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "owner" })
export class Owner {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;
}

@Entity({ name: "account" })
export class Account {
  @PrimaryGeneratedColumn({ name: "id", type: "int" })
  id!: number;

  @Column({ name: "external_id", type: "text" })
  externalId!: string;

  @Column({ name: "tenant_id", type: "text", nullable: true })
  tenantId!: string | null;

  @ManyToOne(() => Owner, { nullable: false })
  owner!: Owner;
}
