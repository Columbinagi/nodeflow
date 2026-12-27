// Minimal Node builtin type declarations for domain test files (excluded from tsconfig.build.json)
declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { input?: string; encoding: 'utf-8' },
  ): string;
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean;
}

declare module 'node:path' {
  export function resolve(...paths: string[]): string;
}

declare const process: {
  cwd(): string;
};
