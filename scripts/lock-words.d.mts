export declare const EMPTY_LOCK: string
export declare function toolkitsMissing(root: string, ids: readonly string[]): string | null
export declare function lockIsEmpty(root: string): boolean
export declare function standingAside(root: string, ids: readonly string[]): { ids: string[]; why: string } | null
export declare function e2eAsideLine(tests: ReadonlyArray<{ file: string; annotations: ReadonlyArray<{ type: string; description?: string }> }>): string | null
export declare function siteAsideLine(reasons: readonly string[], chapters: readonly string[]): string | null
export declare function summarise(line: string | null, env?: Record<string, string | undefined>, say?: (line: string) => void): void
