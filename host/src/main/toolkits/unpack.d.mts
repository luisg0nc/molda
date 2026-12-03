/** The most an archive may be, as it is: 200 MB. */
export const MAX_ARCHIVE_BYTES: number
/** The most a toolkit may be: here, what an archive's files add up to. */
export const MAX_TOOLKIT_BYTES: number
/** The most entries an archive may have. */
export const MOST_ENTRIES: number

/**
 * Unpacks `file` into `into`, an empty folder, which then holds the archive's one top folder (`top`). `bytes` is what
 * its files add up to, and `sha256` is of the archive: of the very bytes that were unpacked, as they were read.
 * Rejects with why, in words that name no folder of this computer, leaving `into` empty. A folder that is not empty
 * to begin with is refused and left as it is.
 */
export function unpack(file: string, into: string, signal?: AbortSignal): Promise<{ top: string; bytes: number; sha256: string }>
