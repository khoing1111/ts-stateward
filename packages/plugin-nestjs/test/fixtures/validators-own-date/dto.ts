// `@Type(() => Date)` names the project's `Date`, not the platform's: with `transform`, nothing
// here converts a value to a platform date, so there is no missing `@IsDate()` to report.
import { IsOptional } from "class-validator";
import { Type } from "class-transformer";
import { Date } from "./stamp.js";
import type { Instant } from "./instant.js";

export class SendDto {
  @IsOptional()
  @Type(() => Date)
  sentAt?: Instant;
}
