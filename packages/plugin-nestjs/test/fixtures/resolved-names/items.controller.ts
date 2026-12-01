import { Body, Controller, Get, Post, Query } from "./barrel.js";
import { Account, loadAccount } from "./account.js";
import { ToNumber } from "./pipes.js";

@Controller("items")
export class ItemsController {
  @Post()
  create(@Body() body: Record<string, unknown>) {
    return body;
  }

  @Get()
  list(@Query("n", ToNumber) n: number) {
    return { n };
  }

  @Get("account")
  account(): Account {
    const options = { select: { token: true } };
    return loadAccount(options);
  }
}
