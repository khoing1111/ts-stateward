import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, Injectable, Module, UseFilters } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { post } from "ledger-client";

export class MissingError extends Error {}
export class LockedError extends Error {}
export class StaleError extends Error {}

const SYNC_ERRORS = [LockedError, StaleError];

function load(id: string): string {
  if (id === "") throw new MissingError("missing");
  return id;
}

@Catch(...SYNC_ERRORS)
export class SyncFilter implements ExceptionFilter {
  catch(_error: Error, _host: ArgumentsHost) {}
}

@Injectable()
export class LedgerService {
  find(id: string): string | null {
    try {
      return load(id);
    } catch (error) {
      if (error instanceof Error && error.message === "missing") return null;
      throw error;
    }
  }

  async record(entry: string): Promise<string> {
    await post(entry);
    return entry;
  }

  sync(): void {
    throw new LockedError("locked");
  }
}

@Controller("ledger")
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @Get("find")
  find() {
    return this.ledger.find("");
  }

  @Get("record")
  record() {
    return this.ledger.record("entry");
  }

  @Get("sync")
  @UseFilters(SyncFilter)
  sync() {
    return this.ledger.sync();
  }
}

@Module({ controllers: [LedgerController], providers: [LedgerService] })
export class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
