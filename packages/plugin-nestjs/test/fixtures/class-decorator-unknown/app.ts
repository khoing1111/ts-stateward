import { Controller, Get, Module, SetMetadata, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CacheTTL } from "@acme/cache-kit";
import { DateRangeGuard, FeatureGuard, HasPermissions, KeyGuard, PermsGuard } from "@acme/perm-kit";

// `PermsGuard`'s facts name `HasPermissions`; the other two guards' reads are not stated.
@Controller("reports")
@UseGuards(PermsGuard, DateRangeGuard)
@HasPermissions("reports:read")
export class ReportsController {
  @Get()
  list() {
    return [];
  }

  @Get("export")
  @UseGuards(FeatureGuard)
  export() {
    return [];
  }
}

// A decorator of another package, where the guard that reads a key from the handler only is a
// package's guard.
@Controller("cached")
@UseGuards(KeyGuard)
@CacheTTL(5)
export class CachedController {
  @Get()
  list() {
    return [];
  }
}

function keyOf(type: string): string {
  return `${type}requiredPermissions`;
}

// The key comes from a function call: built at run time, on a route whose guard's reads are not
// stated.
export const Scoped = (type: string) => SetMetadata(keyOf(type), true);

@Controller("scoped")
@UseGuards(FeatureGuard)
@Scoped("Report")
export class ScopedController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [ReportsController, CachedController, ScopedController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
