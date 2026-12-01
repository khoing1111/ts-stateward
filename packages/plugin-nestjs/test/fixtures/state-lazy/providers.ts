import { Injectable, Module } from "@nestjs/common";

class StorageClient {
  constructor(readonly bucket: string) {}
}

declare function connect(url: string): Promise<StorageClient>;

// insight-service (batch 2, #7): a client made once, from no request data: a shared cache.
@Injectable()
export class StorageService {
  private client?: StorageClient;
  private connecting?: Promise<StorageClient>;
  private byUser?: StorageClient;

  bucket(): string {
    this.client ??= new StorageClient("uploads");
    return this.client.bucket;
  }

  // A cached promise also keeps a rejection.
  async connected(): Promise<StorageClient> {
    if (!this.connecting) this.connecting = connect("https://storage.example");
    return this.connecting;
  }

  // Filled from the method's parameter: the first caller's value stays for every request.
  forUser(user: string): StorageClient {
    this.byUser ??= new StorageClient(user);
    return this.byUser;
  }
}

@Module({ providers: [StorageService] })
export class AppModule {}
