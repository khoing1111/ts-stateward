import { Body, Controller, Post } from "@nestjs/common";
import { BulkDto, PayDto } from "./dto.js";

@Controller("profiles")
export class ProfilesController {
  @Post("pay")
  pay(@Body() body: PayDto) {
    return body;
  }

  @Post("bulk")
  bulk(@Body() body: BulkDto) {
    return body;
  }
}
