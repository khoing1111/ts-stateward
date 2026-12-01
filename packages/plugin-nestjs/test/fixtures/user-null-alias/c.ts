import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser, OptionalGuard } from "./auth.js";
import type { User as Payload } from "./payload.js";

@Controller("u")
export class C {
  @UseGuards(OptionalGuard) @Get("accepts")
  a(@CurrentUser() user: Payload | null) { return user; }

  @UseGuards(OptionalGuard) @Get("refuses")
  b(@CurrentUser() user: Payload) { return user; }
}
