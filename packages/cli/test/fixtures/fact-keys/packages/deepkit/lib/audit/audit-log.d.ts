export declare class AuditLog {
  note(text: string): void;
  write(text: string): Promise<void>;
}
export declare class AuditEntry {
  constructor(text: string);
}
