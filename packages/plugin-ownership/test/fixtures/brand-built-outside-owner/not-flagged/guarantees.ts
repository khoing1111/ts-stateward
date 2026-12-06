// A stated guarantee is not a brand: its `__guarantee:owned` property is optional.
export type Settings = { theme: string } & { readonly "__guarantee:owned"?: true };

export function settings(theme: string): Settings {
  return { theme };
}

// One optional property per trait, so a second trait combines by intersection.
export type Theme = { name: string } & { readonly "__guarantee:owned"?: true };

export function theme(name: string): Theme {
  return { name };
}
