import { Controller, Get, UseGuards } from "@nestjs/common";
import { ClearGuard, FalseOnErrorGuard, HelperGuard, MaybeGuard, OptInGuard, OptionalJwtGuard } from "./auth.js";

@Controller("g")
export class C {
  @UseGuards(OptInGuard) @Get("optin") a() { return 1; }
  @UseGuards(MaybeGuard) @Get("maybe") b() { return 1; }
  @UseGuards(FalseOnErrorGuard) @Get("falseonerror") c() { return 1; }
  @UseGuards(HelperGuard) @Get("helper") d() { return 1; }
  @UseGuards(OptionalJwtGuard) @Get("optionaljwt") e() { return 1; }
  @UseGuards(ClearGuard) @Get("clear") f() { return 1; }
  @Get("open") g() { return 1; }
}
