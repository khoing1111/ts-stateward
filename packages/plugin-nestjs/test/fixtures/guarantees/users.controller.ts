import { ClassSerializerInterceptor, Controller, Get, UseGuards, UseInterceptors } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Exclude } from "class-transformer";
import { Column } from "typeorm";
import {
  CurrentUser,
  DelegatingGuard,
  HeaderGuard,
  JwtAuthGuard,
  type JwtPayload,
  Public,
  ReaderGuard,
  SessionGuard,
  type User,
} from "./auth.js";

// Hidden fields: no guarantee reads them since R135.
export class Account {
  id = 1;

  @Exclude()
  password = "secret";

  @Exclude()
  pin = "0000";

  @Column({ select: false })
  token = "t";
}

declare function anything(): any;
declare const account: Account;

@Controller("users")
@UseInterceptors(ClassSerializerInterceptor)
export class UsersController {
  // `current-user-type` holds: the parameter takes what `JwtStrategy.validate()` returns.
  @UseGuards(AuthGuard("jwt"))
  @Get("me")
  me(@CurrentUser() user: JwtPayload) {
    return user;
  }

  // Broken: `User` has `roles`, which `JwtPayload` lacks.
  @UseGuards(AuthGuard("jwt"))
  @Get("profile")
  profile(@CurrentUser() user: User) {
    return user;
  }

  // Not proven: `ApiKeyStrategy.validate()` declares no return type.
  @UseGuards(AuthGuard("api-key"))
  @Get("key")
  key(@CurrentUser() user: { key: string }) {
    return user;
  }

  // Broken: `handleRequest` replaces the payload with a `Reader`.
  @UseGuards(ReaderGuard)
  @Get("reader")
  reader(@CurrentUser() user: JwtPayload) {
    return user;
  }

  // Broken: a public route, so the user can be `undefined`.
  @Public()
  @UseGuards(JwtAuthGuard)
  @Get("feed")
  feed(@CurrentUser() user: JwtPayload) {
    return user;
  }

  @UseGuards(SessionGuard)
  @Get("account")
  account(): Account {
    return account;
  }

  @UseGuards(HeaderGuard)
  @Get("copy")
  copy() {
    return { ...account };
  }

  @UseGuards(DelegatingGuard)
  @Get("raw")
  raw() {
    return anything();
  }
}
