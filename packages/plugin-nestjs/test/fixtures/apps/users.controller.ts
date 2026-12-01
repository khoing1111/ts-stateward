import { Controller, Get, Query } from "@nestjs/common";
import { Exclude } from "class-transformer";

export class User {
  id = 1;

  @Exclude()
  password = "secret";
}

@Controller("users")
export class UsersController {
  @Get("me")
  me(): User {
    return new User();
  }

  @Get()
  list(@Query("page") page: number): number {
    return page;
  }
}
