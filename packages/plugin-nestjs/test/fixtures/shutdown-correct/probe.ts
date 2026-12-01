// A method the project adds to `NestFactory` that returns no app: what a `NestFactory` method
// makes is read from the type it returns, not from a `create` in its name.
import { NestFactory } from "@nestjs/core";

declare module "@nestjs/core" {
  interface NestFactoryStatic {
    createProbe(): Promise<boolean>;
  }
}

export async function probe(): Promise<boolean> {
  const ready = await NestFactory.createProbe();
  return ready;
}
