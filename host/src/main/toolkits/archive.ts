// A toolkit's archive, as the host reads it. The reader is `unpack.mjs`, which the fetch script runs too, so what
// the app refuses and what that script refuses are one list. What is the host's alone belongs here.

export { MAX_ARCHIVE_BYTES, MAX_TOOLKIT_BYTES, MOST_ENTRIES, unpack } from './unpack.mjs'
