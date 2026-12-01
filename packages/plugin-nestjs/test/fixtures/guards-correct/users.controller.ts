import { Controller, Delete, Get, Param, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiKeyGuard, CurrentUser, Open, Public } from "./auth.js";

// "APP_GUARD global, no mark" in the probe → 401 without a user, so every route is guarded.
@Controller("users")
export class UsersController {
  @Delete(":id")
  remove(@Param("id") id: string) {
    return { id };
  }

  @Get("me")
  me(@Req() request: { user?: unknown }) {
    return request.user;
  }

  @Public()
  @Get("count")
  count() {
    return 1;
  }

  @Open(true)
  @Get("open")
  open() {
    return 1;
  }
}

@Public()
@Controller("health")
export class HealthController {
  @Get()
  check() {
    return { ok: true };
  }
}

// "base controller @UseGuards inherited" in the probe → 401 without a user.
@UseGuards(AuthGuard("jwt"))
export class GuardedController {}

@Controller("reports")
export class ReportsController extends GuardedController {
  @Get()
  list(@CurrentUser() user: unknown) {
    return user;
  }
}

@Public()
@Controller("keys")
export class KeysController {
  @UseGuards(ApiKeyGuard)
  @Get()
  find(@CurrentUser() user: unknown) {
    return user;
  }
}
