declare module "wordkit" {
  global {
    interface WordListConstructor {
      split(text: string): string[];
    }
    var WordList: WordListConstructor;
  }
  export function count(text: string): number;
}
