import { Body, Controller, Get, Patch, Post, Query } from "@nestjs/common";
import {
  CreateProfileDto,
  LabelOnlyDto,
  LabelPickedDto,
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

  @Post("label")
  label(@Body() body: LabelOnlyDto) {
    return body;
  }

  @Post("picked")
  picked(@Body() body: LabelPickedDto) {
    return body;
  }
}
