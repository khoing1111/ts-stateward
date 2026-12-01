declare module "bytekit" {
  global {
    interface ByteBlock {
      size: number;
    }
    interface ByteBlockConstructor {
      from(text: string): ByteBlock;
    }
    var ByteBlock: ByteBlockConstructor;
  }
  export { ByteBlock };
}
