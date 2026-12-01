// A filter whose `@Catch` names a class of the platform that is not an error (`Map`) catches
// nothing a route throws: the route's `TypeError` still reaches it with no HTTP status.
import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, Module, UseFilters } from "@nestjs/common";

@Catch(Map)
export class MapFilter implements ExceptionFilter {
  catch(_error: Map<string, string>, host: ArgumentsHost) {
    host.switchToHttp().getResponse<{ status(code: number): void }>().status(400);
  }
}

@Controller("reports")
@UseFilters(MapFilter)
export class ReportsController {
  @Get()
  list() {
    throw new TypeError("no reports");
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
