export declare function ccxLink(home: string): string
export declare function hasKicad(exists: (path: string) => boolean): boolean
export declare function heldWords(file: string, words: string): string
export declare function outsideStanding(computer: {
  home: string
  env: Record<string, string | undefined>
  exists: (path: string) => boolean
}): { run?: true; skip?: string; fail?: string }
