import {
  Column,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

@Entity({ name: "users" })
@Unique(["tenantId", "email"])
@Index(["orgId", "handle"], { unique: true })
export class User {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  email!: string;

  @Column({ name: "tenant_id", type: "text" })
  tenantId!: string;

  @Column({ name: "org_id", type: "int" })
  orgId!: number;

  @Column({ type: "text" })
  handle!: string;

  @Column({ type: "text", unique: true })
  externalId!: string;

  @Column({ type: "int" })
  balance!: number;
}

// The constraints of these entities are created by the migration.
@Entity()
export class Profile {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  slug!: string;
}

@Entity({ name: "tags" })
export class Tag {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  name!: string;
}

@Entity({ name: "labels" })
export class Label {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  code!: string;
}

// The owner side of a one-to-one: TypeORM creates a unique constraint on `profileId`.
@Entity({ name: "settings" })
export class Settings {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "int" })
  profileId!: number;

  @OneToOne(() => Profile)
  @JoinColumn({ name: "profileId" })
  profile!: Profile;

  @Column({ type: "text" })
  theme!: string;
}

// The migration declares `code` unique in its column definition.
@Entity({ name: "colors" })
export class Color {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  code!: string;
}
