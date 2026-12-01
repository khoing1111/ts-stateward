import { Repository } from "typeorm";
import { Color, Label, Profile, Settings, Tag, User } from "./user.js";

// Probe (TypeORM 0.3.17, PostgreSQL 16): the conflict target matches a unique index in any order;
// `orUpdate` with the column names worked.
export class UsersService {
  constructor(
    private readonly users: Repository<User>,
    private readonly profiles: Repository<Profile>,
    private readonly tags: Repository<Tag>,
    private readonly labels: Repository<Label>,
    private readonly settings: Repository<Settings>,
    private readonly colors: Repository<Color>,
  ) {}

  byOneToOne(profileId: number) {
    return this.settings.upsert({ profileId, theme: "dark" }, ["profileId"]);
  }

  byInlineUnique(code: string) {
    return this.colors.upsert({ code }, ["code"]);
  }

  otherOrder(email: string) {
    return this.users.upsert({ email, tenantId: "t" }, ["email", "tenantId"]);
  }

  asObject(email: string) {
    return this.users.upsert({ email, tenantId: "t" }, { conflictPaths: { tenantId: true, email: true } });
  }

  byKey(id: number) {
    return this.users.upsert({ id, balance: 1 }, ["id"]);
  }

  byIndex(orgId: number) {
    return this.users.upsert({ orgId, handle: "h" }, ["handle", "orgId"]);
  }

  byUniqueColumn(externalId: string) {
    return this.users.upsert({ externalId }, ["externalId"]);
  }

  columnNames() {
    return this.users
      .createQueryBuilder()
      .insert()
      .into(User)
      .values({ email: "a@b", tenantId: "t" })
      .orUpdate(["balance"], ["tenant_id", "email"])
      .execute();
  }

  fromMigrations() {
    return Promise.all([
      this.profiles.upsert({ slug: "a" }, ["slug"]),
      this.tags.upsert({ name: "a" }, ["name"]),
      this.labels.upsert({ code: "a" }, ["code"]),
    ]);
  }
}
