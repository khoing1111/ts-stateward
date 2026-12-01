import { Controller, Get, Param } from "@nestjs/common";

@Controller("accounts")
export class AccountsController {
  @Get(":id")
  find(@Param("id") id: number) {
    return id;
  }

  @Get("by-owner/:ownerId")
  byOwner(@Param("owner") owner: string) {
    return owner;
  }
}
