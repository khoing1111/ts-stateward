// Probe: `nest3-dto.ts`: with a discriminator, `{ kind: "card" }` → 400
// and `{ kind: "card", number: "4111" }` → 201.
import { Type } from "class-transformer";
import { IsArray, IsIn, IsObject, IsString, ValidateNested } from "class-validator";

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

export class Action {
  @IsIn(["delete", "archive"])
  type!: string;

  @IsString()
  id!: string;
}

export class PayDto {
  @ValidateNested()
  @Type(() => BasePayment, {
    discriminator: {
      property: "kind",
      subTypes: [
        { value: CardPayment, name: "card" },
        { value: BankPayment, name: "bank" },
      ],
    },
    keepDiscriminatorProperty: true,
  })
  @IsObject()
  payment!: CardPayment | BankPayment;
}

export class BulkDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => Action)
  actions!: Action[];
}
