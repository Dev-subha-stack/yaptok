export class RpcError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export function wrapDbError(error: unknown): never {
  if (error instanceof RpcError) throw error;
  console.error("Database query failed:", error);
  throw new Error("Database query failed. Please try again later.", { cause: error });
}
