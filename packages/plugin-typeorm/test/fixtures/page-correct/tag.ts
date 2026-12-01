import { Column, Entity, PrimaryGeneratedColumn, Unique } from "typeorm";

// insight-service (batch 1, #2): a tag name is unique within its organization.
@Entity({ name: "tag" })
@Unique(["organizationId", "name"])
export class Tag {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "organization_id", type: "uuid" })
  organizationId!: string;

  @Column({ name: "name", type: "text" })
  name!: string;
}
