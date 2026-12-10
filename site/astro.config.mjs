// molda.luisg.me: static files, with nothing fetched from anywhere else.
import { fileURLToPath } from 'node:url'
import { unified } from '@astrojs/markdown-remark'
import { defineConfig } from 'astro/config'
import { standingAside, toolkitsMissing } from '../scripts/lock-words.mjs'
import { rewriteLinks } from './src/rewriteLinks.mjs'
import { TOOLKITS } from './src/site.mjs'

// The pages draw the three toolkits' logos, manifests and chapters. With an exactly empty lock, those of a toolkit that
// is not here stand aside, and the build says so. Under any other lock one that is not here stops the build, which
// would otherwise fail on whatever read it first.
const root = fileURLToPath(new URL('..', import.meta.url))
const ids = TOOLKITS.map(({ id }) => id)
const missing = toolkitsMissing(root, ids)
const aside = standingAside(root, ids)
if (aside) console.warn(`The site is built without the chapters of ${aside.ids.join(', ')}. ${aside.why}`)
else if (missing) throw new Error(`The site cannot be built. ${missing}`)

export default defineConfig({
  output: 'static',
  site: 'https://molda.luisg.me',
  trailingSlash: 'always',
  // Nothing about a build is sent anywhere, and no tool of Astro's is put in a page.
  devToolbar: { enabled: false },
  markdown: {
    // Astro 7's own processor is Sätteri. The pages are still made by unified, which runs the link rewrite as a rehype
    // plugin, and the words are the writer's own: no quote or dash is changed.
    processor: unified({ smartypants: false, syntaxHighlight: false, rehypePlugins: [rewriteLinks] })
  },
  // The app's tokens, the toolkits' logos and the manual's chapters are read from beside this folder.
  vite: { server: { fs: { allow: ['..'] } } }
})
