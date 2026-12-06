// What macOS's Finder leaves in the folders it shows: `.DS_Store`, and beside a file on a disk that cannot hold its
// extra attributes, a `._` file of them. They are never the person's change. They are passed over on every platform,
// since a folder travels between computers.

/** Whether a name is one of Finder's own files. */
export const isFinderFile = (name: string): boolean => name === '.DS_Store' || name.startsWith('._')
