/**
 * The version of the contract this package is. A host loads a toolkit only if the version it has satisfies the `sdk`
 * range of the toolkit's manifest, and a toolkit's own test can hold its range to this one. A toolkit is not told the
 * host's version: what a later 1.y adds, it finds by testing that it is there.
 */
export const SDK_VERSION = '1.3.0'

/**
 * The three.js a toolkit's UI is handed (`UiHost.scene.three`, and `import 'three'` in the window). It is part of the
 * major version: it stays the same through every 1.y.
 */
export const THREE_VERSION = '0.186.1'
