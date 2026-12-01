/**
 * Columns where a concurrent save may overwrite another, by property name. `& object` keeps
 * `implements` from failing on a type whose only property is optional.
 */
export type LastWriteWins<K extends string> = { readonly __lastWriteWins?: K } & object;
