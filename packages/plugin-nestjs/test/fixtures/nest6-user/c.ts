import { Controller, Get, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { CurrentUser } from "./auth.js";
import type { User } from "./payload.js";

@Controller("u")
export class C {
  @UseGuards(AuthGuard("jwt")) @Get("me")
  me(@CurrentUser() user: User) {
    return user;
  }
}
