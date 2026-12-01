import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1700000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "profile" ("id" SERIAL NOT NULL, "slug" text NOT NULL)`);
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_profile_slug" ON "profile" ("slug")`);
    await queryRunner.query(`ALTER TABLE "public"."tags" ADD CONSTRAINT "UQ_tags_name" UNIQUE ("name")`);
    await queryRunner.query(
      `CREATE TABLE "colors" ("id" SERIAL NOT NULL PRIMARY KEY, "code" text NOT NULL UNIQUE, "hex" numeric(6, 0))`,
    );
    await queryRunner.query(
      `CREATE TABLE "labels" ("id" SERIAL NOT NULL, "code" text NOT NULL, CONSTRAINT "UQ_labels_code" UNIQUE ("code"), CONSTRAINT "PK_labels" PRIMARY KEY ("id"))`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "labels"`);
  }
}
