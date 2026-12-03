import { shownWords } from '../state/home'

/** What an IPC call failed with, without Electron's wrapping, as the person is shown it. */
export const reason = (e: unknown): string => shownWords((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
