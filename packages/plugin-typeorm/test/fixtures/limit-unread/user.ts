import {
  Column,
  Entity,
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

  @OneToMany(() => Order, (order) => order.user)
  orders!: Order[];

  @ManyToMany(() => Role)
  @JoinTable()
  roles!: Role[];

  @OneToOne(() => Profile, (profile) => profile.user)
  profile!: Profile;
}

@Entity({ name: "orders" })
export class Order {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @ManyToOne(() => User, (user) => user.orders)
  user!: User;

  @OneToMany(() => Item, (item) => item.order)
  items!: Item[];
}

@Entity({ name: "items" })
export class Item {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @ManyToOne(() => Order, (order) => order.items)
  order!: Order;
}

@Entity({ name: "roles" })
export class Role {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @Column({ type: "text" })
  name!: string;
}

@Entity({ name: "profiles" })
export class Profile {
  @PrimaryGeneratedColumn({ type: "int" })
  id!: number;

  @OneToOne(() => User, (user) => user.profile)
  user!: User;
}
