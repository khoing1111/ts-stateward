import { Controller, Get, UseGuards } from "@nestjs/common";
import { Awaits, Callback, Finally, Child, CurrentUser, Docs, ErrOnly, Lenient, Maps, Mode, Swallow, type Payload } from "./auth.js";
@Controller("g")
export class C {
  @UseGuards(ErrOnly) @Get("erronly") a() { return 1; }
  @UseGuards(Swallow) @Get("swallow") b() { return 1; }
  @UseGuards(Mode) @Get("mode") c() { return 1; }
  @UseGuards(Callback) @Get("callback") d() { return 1; }
  @UseGuards(Docs) @Get("docs") e() { return 1; }
  @UseGuards(Awaits) @Get("awaits") f() { return 1; }
  @UseGuards(Lenient) @Get("lenient") g() { return 1; }
  @UseGuards(Maps) @Get("maps") h(@CurrentUser() user: Payload) { return user; }
  @UseGuards(Child) @Get("child") i() { return 1; }
  @UseGuards(Finally) @Get("finally") j() { return 1; }
}
