export type AssetProfile = { dataSource: string; symbol: string };

export function readProfiles(text: string): { assetProfiles: AssetProfile[] } {
  return JSON.parse(text) as { assetProfiles: AssetProfile[] };
}

export function readHeaders(text: string): Record<string, string[]> {
  return JSON.parse(text) as Record<string, string[]>;
}

export function readEndpoints(text: string) {
  return JSON.parse(text) as {
    authorizationEndpoint: string;
    tokenEndpoint: string;
    userinfoEndpoint: string;
  };
}

export async function readJsonFile<T>(read: () => Promise<string>): Promise<T> {
  const file = await read();
  return JSON.parse(file) as T;
}

export function databaseUrl(): string {
  const testUrl = process.env.IMMICH_TEST_POSTGRES_URL!;
  return testUrl;
}

export const region = process.env.AWS_REGION as string;
