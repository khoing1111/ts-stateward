// Probe: nest-probe/src/audit-beliefs.ts (NestJS 12.5.1): with `RouterModule.register([{ path:
// "orgs/:orgId", module }])`, `GET /orgs/42/members/7` gave `{"orgId":"42"}`; `@Get("files/*path")`
// with `@Param("path")` gave `{"path":"a,b.txt"}` for `GET /files/a/b.txt`.
import { Controller, Get, Module, Param } from "@nestjs/common";

@Controller("members")
export class MembersController {
  @Get(":id")
  find(@Param("orgId") orgId: string, @Param("id") id: string) {
    return { orgId, id };
  }

  @Get(":id/team")
  team(@Param("teamId") teamId: string) {
    return { teamId };
  }
}

@Module({ controllers: [MembersController] })
export class MembersModule {}

@Controller("files")
export class FilesController {
  @Get("*path")
  file(@Param("path") path: string) {
    return { path };
  }

  @Get("raw/{*rest}")
  raw(@Param("rest") rest: string) {
    return { rest };
  }

  @Get("legacy/(.*)")
  legacy(@Param("name") name: string) {
    return { name };
  }
}
