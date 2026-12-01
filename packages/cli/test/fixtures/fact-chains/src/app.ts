// Package calls no `facts` line states: a chain of three classes, each method returning the next,
// written long enough that the code of each call is shortened; a function that returns its type
// parameter, called for a promise and for a value; one that returns a number; and a method of a
// class the package does not export.
import { Controller, Get, Module } from "@nestjs/common";
import { count, hidden, openChain, retrieve } from "chainkit";

@Controller("reports")
export class ReportsController {
  @Get("chain")
  async chain(): Promise<string> {
    return await openChain("reports").toBeta("a label long enough to shorten").toGamma().finish();
  }

  @Get("retrieved")
  async retrieved(): Promise<string> {
    const label = retrieve(() => "label");
    return `${label}${String(count())}${await retrieve(() => Promise.resolve("value"))}`;
  }

  @Get("hidden")
  hiddenRun(): void {
    hidden().run();
  }
}

@Module({ controllers: [ReportsController] })
export class AppModule {}
