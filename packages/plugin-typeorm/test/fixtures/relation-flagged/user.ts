import {
  Column,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "users" })
export class User {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  name!: string;

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];

  @OneToOne(() => Profile, { eager: true })
  @JoinColumn()
  profile!: Profile;

  @ManyToMany(() => Role)
  @JoinTable()
  roles!: Role[];

  @OneToMany(() => Invoice, (invoice) => invoice.user)
  invoices!: Promise<Invoice[]>;

  @OneToMany(() => Note, (note) => note.user)
  notes?: Note[];
}

@Entity({ name: "orders" })
export class Order {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;
}

@Entity({ name: "profiles" })
export class Profile {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  bio!: string;
}

@Entity({ name: "roles" })
export class Role {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;
}

@Entity({ name: "invoices" })
export class Invoice {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @ManyToOne(() => User, (user) => user.invoices)
  user!: Promise<User>;
}

@Entity({ name: "notes" })
export class Note {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @ManyToOne(() => User, (user) => user.notes)
  user!: User;
}
