// The guide and the chapters are written for the repository, where a relative link is a file of it. On the site such a
// link leads to the file on GitHub.
import { posix, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPOSITORY } from './site.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

export function rewriteLinks() {
  return (tree, file) => {
    const from = file.path ? posix.dirname(relative(root, file.path).split(sep).join('/')) : null
    const walk = (node) => {
      const href = node.tagName === 'a' ? node.properties?.href : undefined
      if (from !== null && typeof href === 'string' && !/^([a-z]+:|#|\/)/i.test(href)) {
        node.properties.href = `${REPOSITORY}/blob/main/${posix.join(from, href)}`
      }
      for (const child of node.children ?? []) walk(child)
    }
    walk(tree)
  }
}
