import { Body, Controller, Get, Patch, Post, Query } from "@nestjs/common";
import {
  CreateProfileDto,
  KindPickedDto,
  KindUnreadDto,
  ListProfilesDto,
  UpdateNameDto,
} from "./dto.js";

@Controller("profiles")
export class ProfilesController {
  @Post()
  create(@Body() body: CreateProfileDto) {
    return body;
  }

  @Patch("name")
  rename(@Body() body: UpdateNameDto) {
    return body;
  }

  @Get()
  list(@Query() query: ListProfilesDto) {
    return query;
  }

  @Post("kind")
  kind(@Body() body: KindPickedDto) {
    return body;
  }

  @Post("unread")
  unread(@Body() body: KindUnreadDto) {
    return body;
  }
}
