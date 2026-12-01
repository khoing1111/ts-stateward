import { Controller, Get } from "@nestjs/common";

@Controller("users")
export class UsersController {
  @Get()
  list() {
    return [];
  }
}

@Controller("metrics")
export class MetricsController {
  @Get()
  read() {
    return {};
  }
}
