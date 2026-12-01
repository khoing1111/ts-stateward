// Probe: `nest3-dto.ts` (NestJS 12.5.1, class-validator 0.14.4,
// class-transformer 0.5.1); each property names the probe's route.
import { Type } from "class-transformer";
import { IsIn, IsObject, IsString, ValidateNested } from "class-validator";

export class BasePayment {
  @IsIn(["card", "bank"])
  kind!: "card" | "bank";
}

export class CardPayment extends BasePayment {
  declare kind: "card";

  @IsString()
  number!: string;
}

export class BankPayment extends BasePayment {
  declare kind: "bank";

  @IsString()
  iban!: string;
}

type Wallet = { kind: "wallet"; id: string };

export class Action {
  @IsIn(["delete", "archive"])
  type!: string;
}

export class PayDto {
  // /base: `{ kind: "card" }` with no `number` → 201.
  @ValidateNested()
  @Type(() => BasePayment)
  @IsObject()
  payment!: CardPayment | BankPayment;

  // /object: `{ kind: "card" }` → 201.
  @IsObject()
  refund!: CardPayment | Wallet;
}

export class BulkDto {
  // /record-object: `{ x1: { type: "nope" }, x2: 5 }` → 201.
  @IsObject()
  actions!: Record<string, Action>;

  // /record-nested: the valid `{ x1: { type: "delete" } }` → 400.
  @ValidateNested({ each: true })
  @Type(() => Action)
  @IsObject()
  byId!: { [id: string]: Action };
}
