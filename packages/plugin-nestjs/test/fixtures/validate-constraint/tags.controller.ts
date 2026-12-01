import { Body, Controller, Post } from "@nestjs/common";
import {
  BulkTagDto,
  CheckedBulkTagDto,
  LabelDto,
  MetadataDto,
  PlainBulkTagDto,
  RenameTagDto,
} from "./dto.js";

@Controller("tags")
export class TagsController {
  @Post("bulk")
  bulk(@Body() body: BulkTagDto) {
    return body;
  }

  @Post("checked")
  checked(@Body() body: CheckedBulkTagDto) {
    return body;
  }

  @Post("plain")
  plain(@Body() body: PlainBulkTagDto) {
    return body;
  }

  @Post("metadata")
  metadata(@Body() body: MetadataDto) {
    return body;
  }

  @Post("rename")
  rename(@Body() body: RenameTagDto) {
    return body;
  }

  @Post("label")
  label(@Body() body: LabelDto) {
    return body;
  }
}
