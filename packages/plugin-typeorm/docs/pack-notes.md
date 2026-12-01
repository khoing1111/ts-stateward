## Use with `eslint-plugin-typeorm-typescript`

[eslint-plugin-typeorm-typescript](https://www.npmjs.com/package/eslint-plugin-typeorm-typescript) checks entity declarations: a column type that does not match its TypeScript type (`bigint` or `decimal` typed `number`), a nullable column or relation whose type does not include `null`, and a column without a `name`. Its recommended config turns on the type checks; `enforce-column-name` with `specifyName: "always"` requires a `name` on every column, and its `prefer` option (`"snake_case"`, the default, or `"lowerCamelCase"`) sets the case of the names:

```js
// eslint.config.js
import typeormTypescriptRecommended from "eslint-plugin-typeorm-typescript/recommended";

export default [
  typeormTypescriptRecommended,
  {
    rules: {
      "typeorm-typescript/enforce-column-name": [
        "error",
        { prefer: "snake_case", specifyName: "always" },
      ],
    },
  },
];
```

Version 0.5.5 reports `bigint` and `decimal` columns typed `number`. Neither it nor stateward reports `numeric`, `int8` or `date` columns, which pg also returns as strings: type them `string`, or give them a `transformer`.

## Considered and left to ESLint

stateward has no rule that requires a `name` on every column or checks its case. [`enforce-column-name`](https://www.npmjs.com/package/eslint-plugin-typeorm-typescript) does both, with a suggested fix: `specifyName: "always"` requires the `name`, and `prefer` (`"snake_case"`, the default, or `"lowerCamelCase"`) sets its case, as in the configuration above. Neither tool checks table names in `@Entity("…")`.
