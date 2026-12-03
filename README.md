# MOLDA

MOLDA is a Linux desktop workbench where an AI coding agent, Claude Code, builds things with toolkits. You open a
project folder and chat with the agent there, and the toolkits MOLDA loads decide what it can build. A printed case,
the circuit board inside it and a strength check of the arm that holds it can all be in one project.

The site, [molda.luisg.me](https://molda.luisg.me), has the manual.

## What you get

A project is made of items, such as a part or a board. Each item is a folder of the project, and `molda.json` lists
them, each with its place. You or Claude can make one. MOLDA asks you before Claude does, unless the chat is in a mode
where you've already allowed edits. MOLDA builds an item each time its sources are saved, draws the last good build and
keeps a copy of each build's sources in the project. You can compare two builds.

The Assembly draws every item together in one 3D scene. A link says what one item does to another, and a requirement
on a link is checked again after each good build. Click something to select it, or pick up the Pin tool and click to
leave a note there, and your next prompt tells Claude about it. Press `?` in a 3D view for its keys. Claude can also
take you to a view, or take a picture of one so it can see for itself.

## Install

MOLDA runs on x86-64 Linux. Download the AppImage or the `.tar.gz` of the
[latest release](https://github.com/luisg0nc/molda/releases/latest), with its `SHA256SUMS`, and check what you took:

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

The AppImage is one file: make it executable and run it. It needs `fusermount3` or `fusermount`, and it doesn't need
libfuse2. The `.tar.gz` is the same app as a folder to unpack, with the program `molda` in it.

MOLDA doesn't include the agent. Install [Claude Code](https://code.claude.com/docs) and sign in with your own account.
[The install page](https://molda.luisg.me/install/) says the rest, and
[what to do when the window's sandbox is off](docs/manual/install.md).

## The toolkits

Three toolkits come with MOLDA, each from a repository of its own.

| Toolkit | What it does | What it needs |
|---|---|---|
| [torno](https://github.com/luisg0nc/torno) | Parts to make, each a Python model written with [build123d](https://github.com/gumyr/build123d) | Nothing to install. Its first setup downloads about 900 MB |
| [pino](https://github.com/luisg0nc/pino) | Circuit boards, each a `board.py` file that [KiCad](https://www.kicad.org/) builds into a schematic, a board and a 3D model | KiCad 10 with its symbol and footprint libraries |
| [limite](https://github.com/luisg0nc/limite) | Strength checks of torno parts, meshed with gmsh and solved with CalculiX | CalculiX 2.20 or later, and torno |

Each of them has a Python environment of its own, which [uv](https://docs.astral.sh/uv/) makes. The download comes with
uv. The first time, open the Toolkits room and press "Make it now" under the toolkit.

While a board builds, pino asks [jlcsearch](https://github.com/tscircuit/jlcsearch) about the stock of its parts, and
sends it part numbers or search words. If it can't be reached, the build uses what it looked up before. To route
boards, press "Install the router" under pino, which fetches
[KiCadRoutingTools](https://github.com/drandyhaas/KiCadRoutingTools) and the Python packages it needs.

You can write a toolkit of your own. [Writing a toolkit](docs/toolkits.md) is the guide, and `toolkits/example/` is a
small one that shows the contract and builds nothing real. The toolkit SDK, `@molda/sdk`, is at 1.0 and follows semver.
It isn't on npm: each version is a file on a release of this repository. The `@molda` name on npm belongs to someone
else, so never install `@molda/sdk` from the npm registry. A toolkit is trusted code. It runs with your rights and
MOLDA doesn't sandbox it.

## Run it from source

You need Linux, Node 22.12 or later, pnpm 10, uv for the toolkits' engines, and Claude Code installed and signed in.

```sh
pnpm install
pnpm start                    # opens the project you had open last, if any
pnpm start path/to/project    # opens that folder
```

`pnpm install` also fetches the toolkits that [`toolkits.lock.json`](toolkits.lock.json) pins into `toolkits/`.
`pnpm start` runs [`scripts/molda`](scripts/molda), which builds the app and the example toolkit when their sources
have changed.

## Help out

[CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change. Report a security problem in private, as
[SECURITY.md](SECURITY.md) says.

## Licence

[Apache-2.0](LICENSE). See [NOTICE](NOTICE). MOLDA is not affiliated with Anthropic.
