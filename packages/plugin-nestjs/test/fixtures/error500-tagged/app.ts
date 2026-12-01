// A package whose types say `@throws {Error}` on a method, and whose code throws on one: neither
// is its contract. `bq-kit` is written by the test.
import { Controller, Get } from "@nestjs/common";
import { client } from "bq-kit";

@Controller("bq")
export class BqController {
  @Get()
  async list() {
    return client.query({ query: "select 1" });
  }

  @Get("strict")
  async strict() {
    return client.queryStrict({ query: "select 1" });
  }
}
