import { Controller, Get, Module } from "@nestjs/common";

@Controller("users")
export class UsersController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [UsersController] })
export class UsersModule {}
