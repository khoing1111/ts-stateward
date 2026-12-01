## Coding standards that ESLint checks

Some team standards are about how code is written, not what it does. ESLint checks them on one file
at a time, with a fix where one exists, so stateward does not repeat them. Each line below was run
on a sample with ESLint 10.14 and typescript-eslint 8.72:

```js
// eslint.config.js
import tseslint from "typescript-eslint";

export default tseslint.config({
  files: ["src/**/*.ts"],
  extends: [tseslint.configs.base],
  rules: {
    // `type` instead of `interface` (has a fix)
    "@typescript-eslint/consistent-type-definitions": ["error", "type"],
    "no-restricted-syntax": [
      "error",
      {
        // more than two parameters: take one object. Constructors are left out,
        // because NestJS injects dependencies through them.
        selector:
          ":matches(FunctionDeclaration, ArrowFunctionExpression, MethodDefinition[kind!='constructor'] > FunctionExpression)[params.length>2]",
        message: "Take one object parameter instead of more than two parameters.",
      },
      {
        selector:
          "ClassDeclaration[id.name=/Dto$/] > ClassBody > PropertyDefinition[definite!=true][optional!=true][value=null]",
        message: "Declare a DTO property with `!` (always present) or `?` (optional).",
      },
      {
        selector:
          "MethodDefinition:has(Decorator > CallExpression[callee.name='Delete']):not(:has(Decorator > CallExpression[callee.name='HttpCode']))",
        message: "Set the status of a `@Delete` handler with `@HttpCode`.",
      },
    ],
  },
});
```

- The DTO selector finds DTOs by a class name ending in `Dto`. `nestjs/validator-type-mismatch`
  reports a `!` that does not hold, for example a property `whitelist` strips.
- Column names (a `name` on every `@Column`, in snake_case): see the TypeORM pack's notes, which
  use `eslint-plugin-typeorm-typescript`.
