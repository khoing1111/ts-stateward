// A pipe class from a private package: read by the output its types declare (`string`).
declare module "@acme/timezone" {
  import type { PipeTransform } from "@nestjs/common";
  export class TimezoneValidator implements PipeTransform<string, string> {
    transform(value: string): string;
  }
}
