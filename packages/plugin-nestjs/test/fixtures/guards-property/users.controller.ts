// Probe: `nest3-guards.ts` ("no guard: DELETE reachable" → 200).
import { CanActivate, Controller, Delete, Get, Param, Req, UseGuards } from "@nestjs/common";
import { Auth, CurrentUser, JwtAuthGuard } from "./auth.js";

const guards: CanActivate[] = [];

@Controller("users")
export class UsersController {
  @UseGuards(JwtAuthGuard)
  @Get(":id")
  find(@Param("id") id: string) {
    return { id };
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return { id };
  }

  // "no guard: req.user" in the probe → `undefined`.
  @Get("me")
  me(@Req() request: { user?: unknown }) {
    return request.user;
  }

  // Passport's property is `account`: this is the user's read.
  @Get("account")
  account(@Req() request: { account?: unknown; ip?: string }) {
    return { account: request.account, ip: request.ip };
  }

  @Get("profile")
  profile(@CurrentUser() user: unknown) {
    return user;
  }

  @Auth()
  @Get("settings")
  settings(@CurrentUser() user: unknown) {
    return user;
  }

  @UseGuards(guards[0] ?? JwtAuthGuard)
  @Get("dynamic")
  dynamic() {
    return {};
  }
}
