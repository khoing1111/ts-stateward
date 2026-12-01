// Calls into Node's `path` module, imported by each of its names, default, namespace, named and
// `require`, and a
// call of `@nestjs/config`'s `ConfigService`. The test writes `@types/node`, in each of its
// declaration styles, and states the facts in the config.
import { Controller, Get, Param } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import bare from "path";
import * as bareSpace from "path";
import prefixed from "node:path";
import * as prefixedSpace from "node:path";
import { join as bareJoin } from "path";
import { join as prefixedJoin } from "node:path";
import required = require("path");
import prefixedRequired = require("node:path");

@Controller("files")
export class FilesController {
  constructor(private readonly config: ConfigService) {}

  @Get("bare")
  bare() {
    return bare.join("a", "b");
  }

  @Get("bare-namespace")
  bareNamespace() {
    return bareSpace.join("a", "b");
  }

  @Get("prefixed")
  prefixed() {
    return prefixed.join("a", "b");
  }

  @Get("prefixed-namespace")
  prefixedNamespace() {
    return prefixedSpace.join("a", "b");
  }

  @Get("bare-named")
  bareNamed() {
    return bareJoin("a", "b");
  }

  @Get("prefixed-named")
  prefixedNamed() {
    return prefixedJoin("a", "b");
  }

  @Get("required")
  required() {
    return required.join("a", "b");
  }

  @Get("prefixed-required")
  prefixedRequired() {
    return prefixedRequired.join("a", "b");
  }

  @Get("setting")
  setting() {
    return this.config.get<string>("x");
  }

  // `new URL` throws a `TypeError` for text that is not a URL: a check of its argument.
  @Get("link/:text")
  link(@Param("text") text: string) {
    return new URL(text).href;
  }
}
