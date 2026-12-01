/** A standard `Disposable`. */
export class Socket implements Disposable {
  send(text: string): void {
    void text;
  }
  [Symbol.dispose](): void {}
}

export function connect(): Socket {
  return new Socket();
}
