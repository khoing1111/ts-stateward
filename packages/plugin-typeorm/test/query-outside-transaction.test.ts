import { describe, expect, it } from "vitest";
import { check, checkOutside, shown } from "./helpers.js";
import type { Shown } from "./helpers.js";

function findings(name: string): Shown[] {
  return shown(check(name, "query-outside-transaction"));
}

const outside = (query: string, line: number) =>
  `\`${query}\` runs outside the transaction started at line ${String(line)}, so it is not rolled back with it`;

const reads = (query: string, line: number) =>
  `\`${query}\` does not see the writes of the transaction started at line ${String(line)} and takes a second connection`;

function problem(at: string, message: string, hint: string): Shown {
  return { kind: "problem", file: "accounts.ts", at, message, hint };
}

describe("typeorm/query-outside-transaction: reported", () => {
  it("reports each query that does not use the transaction's manager, directly or through a call", () => {
    expect(findings("tx-flagged")).toEqual([
      problem(
        'this.audits.save({ msg: "via global repository" })',
        outside("this.audits.save(…)", 14),
        "use the transaction's manager: `em.getRepository(Audit).save(…)`",
      ),
      problem(
        'this.ds.manager.save(Audit, { msg: "via ds.manager" })',
        outside("this.ds.manager.save(…)", 14),
        "use the transaction's manager: `em.save(…)`",
      ),
      problem(
        "this.ds.query(`insert into audit(msg) values ('via ds.query')`)",
        outside("this.ds.query(…)", 14),
        "use the transaction's manager: `em.query(…)`",
      ),
      problem(
        "this.ds.getRepository(Audit).count()",
        reads("this.ds.getRepository(Audit).count(…)", 14),
        "use the transaction's manager: `em.getRepository(Audit).count(…)`",
      ),
      problem(
        'this.ds.query("select count(*) from audit")',
        reads("this.ds.query(…)", 14),
        "use the transaction's manager: `em.query(…)`",
      ),
      problem(
        'this.audits.createQueryBuilder("a")',
        reads("this.audits.createQueryBuilder(…)", 14),
        "use the transaction's manager: `em.getRepository(Audit).createQueryBuilder(…)`",
      ),
      problem(
        "this.audits.createQueryBuilder()",
        outside("this.audits.createQueryBuilder(…)", 14),
        "use the transaction's manager: `em.getRepository(Audit).createQueryBuilder(…)`",
      ),
      problem(
        'this.log.record("through a service")',
        outside("this.audits.save(…)", 14),
        "pass `em` to `record` and use it there: `em.getRepository(Audit).save(…)`",
      ),
      problem(
        'this.log.recordWith(this.ds.manager, "a global manager passed in")',
        outside("manager.save(…)", 14),
        "pass `em` to `recordWith` in place of `this.ds.manager`",
      ),
      problem(
        'appDataSource.manager.save(Audit, { msg: "via a module-level data source" })',
        outside("appDataSource.manager.save(…)", 30),
        "use the transaction's manager: `queryRunner.manager.save(…)`",
      ),
    ]);
  });

  it("reports a write as an error and a read as a warning", () => {
    const severities = check("tx-flagged", "query-outside-transaction").map((finding) =>
      finding.kind === "problem"
        ? `${finding.severity} ${finding.message.split(" ")[0] ?? ""}`
        : "",
    );
    expect(severities.slice(0, 7)).toEqual([
      "error `this.audits.save(…)`",
      "error `this.ds.manager.save(…)`",
      "error `this.ds.query(…)`",
      "warning `this.ds.getRepository(Audit).count(…)`",
      "warning `this.ds.query(…)`",
      "warning `this.audits.createQueryBuilder(…)`",
      "error `this.audits.createQueryBuilder(…)`",
    ]);
  });

  it("points a call at the query it reaches in the other file", () => {
    const [viaService] = check("tx-flagged", "query-outside-transaction").filter((finding) =>
      finding.hint.startsWith("pass `em` to `record` "),
    );
    expect(viaService).toMatchObject({
      kind: "problem",
      severity: "error",
      related: [{ message: "`this.audits.save(…)` runs here" }],
    });
    const related = viaService?.kind === "problem" ? viaService.related : undefined;
    expect(related?.[0]?.location.file).toMatch(/audit-log\.ts$/);
  });
});

describe("typeorm/query-outside-transaction: not reported", () => {
  it("accepts the manager, its repositories, a manager passed in, and queries after the commit", () => {
    expect(findings("tx-correct")).toEqual([]);
  });
});

describe("typeorm/query-outside-transaction: not checked", () => {
  it("says what to write for a factory's repository, an interface method and a callback passed in", () => {
    expect(findings("tx-unread")).toEqual([
      {
        kind: "unknown",
        file: "accounts.ts",
        at: 'audits.save({ msg: "from a factory" })',
        message:
          "not checked: whether `audits.save(…)` runs in the transaction started at line 17: where `audits` comes from cannot be read",
        hint: "use the transaction's manager: `manager.getRepository(Audit).save(…)`",
      },
      {
        kind: "unknown",
        file: "accounts.ts",
        at: 'this.writer.write("through an interface")',
        message:
          "not checked: whether `this.writer.write(…)` queries outside the transaction at line 17: its body cannot be read",
        hint: "if it queries, pass it `manager`",
      },
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "work",
        message:
          "not checked: whether queries escape the transaction started at line 22: its callback cannot be read",
        hint: "write the callback in the call: `transaction(async (manager) => …)`",
      },
      {
        kind: "unknown",
        file: "accounts.ts",
        at: "this.ds.query(sql)",
        message:
          "not checked: whether `this.ds.query(…)` writes outside the transaction at line 34: its SQL is not read",
        hint: "use the transaction's manager: `manager.query(…)`",
      },
      {
        kind: "unknown",
        file: "accounts.ts",
        at: 'this.audits.createQueryBuilder("audit")',
        message:
          "not checked: whether `this.audits.createQueryBuilder(…)` writes outside the transaction at line 34: its query builder chain is not read",
        hint: "use the transaction's manager: `manager.getRepository(Audit).createQueryBuilder(…)`",
      },
    ]);
  });
});

describe("typeorm/query-outside-transaction: a method the version does not have", () => {
  it("does not assume what a method removed in the project's version runs", () => {
    const found = checkOutside("tx-absent", "query-outside-transaction", { typeorm: "^1.1.0" });
    expect(found.map((one) => [one.kind, one.message, one.hint])).toEqual([
      [
        "unknown",
        "not checked: whether `this.users.exist(…)` writes outside the transaction at line 21: `exist` was removed in TypeORM 1.0.0",
        "use the transaction's manager: `manager.getRepository(User).exist(…)`",
      ],
    ]);
  });
});
