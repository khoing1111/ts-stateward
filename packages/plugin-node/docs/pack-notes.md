## Request bodies

This pack reads data that enters through the platform: `JSON.parse`, `fetch`, `process.env`. A request body read through a framework is checked by that framework's pack: in NestJS, `nestjs/input-type-mismatch` compares a handler's parameter type with what the request delivers.
