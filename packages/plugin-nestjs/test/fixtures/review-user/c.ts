import { Controller, Get, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { CurrentUser, DocsUser, EnrichGuard, GenericGuard, OptionalGuard } from "./auth.js";
import type { User } from "./entity.js";
import type { User as Payload } from "./payload.js";

@Controller("u")
export class C {
  @UseGuards(AuthGuard("jwt")) @Get("samename")
  a(@CurrentUser() user: User) { return user.roles.length; }

  @UseGuards(AuthGuard("jwt"), EnrichGuard) @Get("enriched")
  b(@CurrentUser() user: Payload) { return user.sub.length; }

  @UseGuards(AuthGuard("loose")) @Get("loose")
  c(@CurrentUser() user: { sub: string; email: string }) { return user.email.length; }

  @UseGuards(AuthGuard("mixed")) @Get("mixed")
  d(@CurrentUser() user: Payload) { return user; }

  @UseGuards(AuthGuard("dyn")) @Get("dyn")
  e(@CurrentUser() user: Payload) { return user; }

  @UseGuards(GenericGuard) @Get("generic")
  f(@CurrentUser() user: Payload) { return user; }

  @UseGuards(OptionalGuard) @Get("optional")
  g(@CurrentUser() user: Payload) { return user; }

  @UseGuards(AuthGuard("jwt")) @Get("docs")
  h(@DocsUser() user: Payload) { return user; }

  @UseGuards(AuthGuard(["jwt", "loose"])) @Get("two")
  i(@CurrentUser() user: Payload) { return user; }
}
