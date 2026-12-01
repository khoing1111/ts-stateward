import { Body, Controller, Post } from "@nestjs/common";

type UnsubscribeBody = { email: string; token: string };

// No `ValidationPipe` runs anywhere in this app: the body is what the client sent.
@Controller("unsubscribe")
export class UnsubscribeController {
  @Post()
  unsubscribe(@Body() body: { t?: string; email?: string }) {
    return body.t;
  }

  @Post("confirm")
  confirm(@Body() body: UnsubscribeBody) {
    return body.email;
  }
}
