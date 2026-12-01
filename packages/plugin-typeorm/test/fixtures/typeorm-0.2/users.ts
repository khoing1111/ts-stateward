// TypeORM 0.2 takes an id or the conditions first: `findOne(id?, options?)`,
// `findOne(conditions?, options?)` (nestjs-realworld-example-app runs 0.2.24). The 0.3 types this
// fixture compiles against do not declare these forms; stateward reads the calls all the same.
import type { Repository } from "typeorm";
import { Article, User } from "./user.js";

export class UserService {
  constructor(
    private readonly users: Repository<User>,
    private readonly articles: Repository<Article>,
  ) {}

  // nestjs-realworld-example-app src/article/article.service.ts:134: `user.favorites` after
  // `findOne(id)`, which loads no relation.
  async favorite(id: number, slug: string): Promise<number> {
    const article = await this.articles.findOne({ slug });
    const user = await this.users.findOne(id);
    return user.favorites.findIndex((one) => one.id === article?.id);
  }

  // nestjs-realworld-example-app src/user/user.service.ts:77: `delete` of a relation that was
  // not loaded removes nothing and reads nothing.
  async update(id: number, name: string): Promise<User> {
    const toUpdate = await this.users.findOne(id);
    delete toUpdate.favorites;
    return this.users.save(Object.assign(toUpdate, { email: name }));
  }

  // The same read with the relation loaded by the options after the id.
  async favorites(id: number): Promise<number> {
    const user = await this.users.findOne(id, { relations: ["favorites"] });
    return user.favorites.length;
  }

  // nestjs-realworld-example-app src/profile/profile.service.ts:24: an id that can be
  // `undefined` gives the first row of the table.
  async profile(id?: number): Promise<User | undefined> {
    return this.users.findOne(id);
  }

  // A condition that is `undefined` compares with `NULL` in 0.2 and matches nothing.
  async byEmail(email?: string): Promise<User | undefined> {
    return this.users.findOne({ email });
  }
}
