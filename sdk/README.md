# @molda/sdk

The contract between [MOLDA](https://molda.luisg.me) and a toolkit. MOLDA is a Linux desktop workbench where an AI
coding agent builds things, and a toolkit teaches it one domain. This package has the types of what MOLDA hands a
toolkit, the check MOLDA runs on a toolkit's manifest, and a few constants.

## Install

`@molda/sdk` isn't on npm. Each version is a file on a release of MOLDA's repository, and you install it by its
address:

```sh
pnpm add -D https://github.com/luisg0nc/molda/releases/download/sdk-v1.0.0/molda-sdk-1.0.0.tgz zod
```

The `@molda` name on npm belongs to someone else, so never install `@molda/sdk` from the npm registry.

You bring your own zod, 4.1.13 or later, and bundle it with your toolkit. If your toolkit has a UI, also add
`three@0.186.1` and `@types/three@0.186.0`. MOLDA hands the window that version of three.js, so don't bundle it. The
types of the main module use Node's, so add `@types/node` 22 or later too.

The package has two entries. `@molda/sdk` is for the main module and needs no DOM. `@molda/sdk/ui` is for the module
that runs in MOLDA's window.

## A small toolkit

A toolkit is a folder with a `toolkit.json` and the modules it names. This main module gives the agent one tool:

```ts
import type { MainHost } from '@molda/sdk'
import { z } from 'zod'

export function activate(host: MainHost): void {
  host.tools.register({
    name: 'echo',
    description: 'Says your text back',
    input: { text: z.string().max(2000) },
    run: ({ text }) => ({ text: `You said: ${text}` })
  })
}
```

Bundle it into one file, `dist/main.js`, with `"type": "module"` in the toolkit's `package.json`. Put this
`toolkit.json` beside `dist/`:

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "0.1.0",
  "sdk": "^1.0.0",
  "description": "Says your text back",
  "items": [],
  "dependsOn": [],
  "main": "dist/main.js"
}
```

[Writing a toolkit](https://github.com/luisg0nc/molda/blob/main/docs/toolkits.md) is the full guide. It also says
what a later 1.y of this package may change.

## Licence

Apache-2.0.
