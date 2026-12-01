/**
 * Columns that hold a local time on purpose, by property name. `& object` keeps `implements` from
 * failing on a type whose only property is optional.
 */
export type LocalTimestamp<K extends string> = { readonly __localTimestamp?: K } & object;
