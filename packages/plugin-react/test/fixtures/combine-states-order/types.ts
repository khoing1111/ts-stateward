export interface User { name: string }
export interface Team { title: string }
export declare function pick(): User | Team;
export declare function unlockWith(pin: string): Promise<void>;
