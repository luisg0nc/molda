<p align="center">
  <img src="host/src/assets/molda.svg" alt="The MOLDA logo: the four corners of a frame around a piece, on a yellow tile" width="96" height="96">
</p>

<h1 align="center">MOLDA</h1>

<p align="center">
  A desktop workbench where an AI coding agent builds things with toolkits.<br>
  Parts, circuit boards and their strength checks, together in one project.
</p>

<p align="center">
  <a href="https://github.com/luisg0nc/molda/actions/workflows/ci.yml"><img src="https://github.com/luisg0nc/molda/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0 licence"></a>
</p>

<p align="center">
  <a href="https://molda.luisg.me">molda.luisg.me</a> ·
  <a href="https://molda.luisg.me/install/">Install</a> ·
  <a href="docs/toolkits.md">Writing a toolkit</a>
</p>

<p align="center">
  <a href="#why-molda">Why</a> ·
  <a href="#features">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#the-toolkits">Toolkits</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luisg0nc/molda/main/docs/images/hero-dark.png">
    <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/docs/images/hero.png" alt="A MOLDA demo project in 3D: a printed box with six push buttons coming through its lid, held out on a clamp arm" width="700">
  </picture>
</p>

> [!NOTE]
> MOLDA is new. It runs on x86-64 Linux, and on Apple silicon Macs as a preview: "built and smoke-tested by CI; a chat
> with Claude was not tried on a Mac". An Intel Mac cannot run it. Expect rough edges, and please
> [open an issue](https://github.com/luisg0nc/molda/issues) when you find one.

## Why MOLDA

MOLDA is a desktop workbench where an AI coding agent, Claude Code, builds things with toolkits. You open a
project folder and chat with the agent there, and the toolkits MOLDA loads decide what it can build. A printed case,
the circuit board inside it and a strength check of the arm that holds it can all be in one project.

The picture above is that kind of project, the demo on [MOLDA's site](https://molda.luisg.me): a box and a clamp arm
made with torno, a button board made with pino and a study of the arm made with limite.

<p align="center">
  <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/docs/images/loop.svg" alt="The loop: you ask or point at something, MOLDA tells Claude Code what you selected, Claude Code edits the item's source files, the toolkit builds it on every save, MOLDA draws and checks it, and you ask for the next thing" width="800">
</p>

## Features

- **Projects made of items.** An item is a part, a board or whatever else a toolkit makes. Each is a folder of the
  project, and `molda.json` lists them, each with its place. You or Claude can make one. MOLDA asks you before Claude
  does, unless the chat is in a mode where you've already allowed edits.
- **Built on every save.** MOLDA builds an item each time its sources are saved and draws the last good build. It
  keeps a copy of each build's sources in the project, and you can compare two builds.
- **One 3D scene.** The Assembly draws every item together.
- **Requirements that are checked again.** A link says what one item does to another, and a requirement on a link is
  checked again after each good build.
- **Point, don't describe.** Click something to select it, or pick up the Pin tool and click to leave a note there,
  and your next prompt tells Claude about it. Press `?` in a 3D view for its keys.
- **Claude can show you.** It can take you to a view, or take a picture of one so it can see for itself.
- **Your own toolkits.** MOLDA gets what it can build from the toolkits it loads, and you can write one.

## Getting started

### Requirements

- x86-64 Linux, or an Apple silicon Mac with macOS 13 or later.
- [Claude Code](https://code.claude.com/docs), installed and signed in with your own account. MOLDA doesn't include
  the agent.
- For the AppImage on Linux, `fusermount3` or `fusermount`. It doesn't need libfuse2.
- What each toolkit needs, in [the table below](#the-toolkits).

### Install

On Linux, download the AppImage or the `.tar.gz` of the
[latest release](https://github.com/luisg0nc/molda/releases/latest), with its `SHA256SUMS`, and check what you took:

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

The AppImage is one file: make it executable and run it. The `.tar.gz` is the same app as a folder to unpack, with the
program `molda` in it.

On a Mac, download the `.dmg` or the `.zip`, move MOLDA into Applications and follow
[On macOS](docs/manual/install.md#on-macos): macOS stops the app the first time, and KiCad and CalculiX are installed
another way there.

[The install page](https://molda.luisg.me/install/) says the rest, and
[what to do when the window's sandbox is off](docs/manual/install.md).

### First setup

torno, pino, limite and tunel each have a Python environment of their own, which [uv](https://docs.astral.sh/uv/)
makes. The download comes with uv. The first time, open the Toolkits room and press "Make it now" under each of them you
want. You need to be online for that. guia needs no setup.

With no projects yet, MOLDA opens on "What are you making?". What you answer becomes the first entry of the project's
brief and the first thing Claude is sent. If you already have a folder, press "Open a folder" instead.

## The toolkits

Five toolkits come with MOLDA, each from a repository of its own.

| Toolkit | What it does | What it needs |
|---|---|---|
| [torno](https://github.com/luisg0nc/torno) | Parts to make, each a Python model written with [build123d](https://github.com/gumyr/build123d) | Nothing to install. Its first setup downloads about 900 MB |
| [pino](https://github.com/luisg0nc/pino) | Circuit boards, each a `board.py` file that [KiCad](https://www.kicad.org/) builds into a schematic, a board and a 3D model | KiCad 10 with its symbol and footprint libraries |
| [limite](https://github.com/luisg0nc/limite) | Strength checks of torno parts, meshed with gmsh and solved with CalculiX | CalculiX 2.20 or later, and torno |
| [tunel](https://github.com/luisg0nc/tunel) | Flow studies of torno parts in a wind tunnel on your computer: the drag, the lift and the pressure on the skin, meshed with gmsh and solved with OpenFOAM | OpenFOAM from ESI (openfoam.com), version v2406 or later, and torno. Linux only |
| [guia](https://github.com/luisg0nc/guia) | A booklet for a project: one list of what to buy, order and make, and the steps to put it together, which you tick off and export as a web page | Nothing to install. It starts switched off in a new project |

<table>
  <tr>
    <th width="25%">torno</th>
    <th width="25%">pino</th>
    <th width="25%">tunel</th>
    <th width="25%">limite</th>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-torno-dark.png">
        <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-torno-light.png" alt="The demo car taken apart: the shell and the wing lifted off the chassis, with the boards, the battery, the motor and the steering servo in place">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-pino-dark.png">
        <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-pino-light.png" alt="The car's three boards seen from above: the controller with its ESP32-C3 module, the radio with a socket for the antenna, and the light bar with two white LEDs">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-tunel-dark.png">
        <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-tunel-light.png" alt="The car's flow study: the shell, the wing and the wheels coloured by the pressure of the air, with lines that show where the air goes">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-limite-dark.png">
        <img src="https://raw.githubusercontent.com/luisg0nc/molda/main/site/public/model/still-limite-light.png" alt="The study of the car's wing: the wing coloured by stress, a yellow arrow where a hand lifts it and a see-through copy that shows how it bends">
      </picture>
    </td>
  </tr>
</table>

While a board builds, pino asks [jlcsearch](https://github.com/tscircuit/jlcsearch) about the stock of its parts, and
sends it part numbers or search words. If it can't be reached, the build uses what it looked up before. To route
boards, press "Install the router" under pino, which fetches
[KiCadRoutingTools](https://github.com/drandyhaas/KiCadRoutingTools) and the Python packages it needs.

### Write your own

You can write a toolkit of your own. [Writing a toolkit](docs/toolkits.md) is the guide, and `toolkits/example/` is a
small one that shows the contract and builds nothing real. The toolkit SDK, `@molda/sdk`, is at 1.4 and follows semver.
It isn't on npm: each version is a file on a release of this repository. The `@molda` name on npm belongs to someone
else, so never install `@molda/sdk` from the npm registry. A toolkit is trusted code. It runs with your rights and
MOLDA doesn't sandbox it.

## How it works

A project is a folder on your computer. The demo's has these, among other files:

```text
sim-panel/
  molda.json              the items, their places and the links between them
  box/box.py              a torno part
  arm/arm.py              another torno part
  buttons/board.py        a pino board
  arm-load/study.json     a limite study of the arm
```

MOLDA runs Claude Code as a command-line program behind a chat of its own, and gives it tools through an MCP server.
The agent writes an item's sources, the item's toolkit builds them, and MOLDA draws what came out. The builds and the
brief, which holds what you want of the items, are kept in the project's `.molda/` folder. MOLDA never runs git.

The app is written in TypeScript with Electron and React. It knows nothing about parts or circuit boards by itself. A
toolkit teaches it that, and is written against `@molda/sdk` alone.

## Contributing

Issues and pull requests are welcome. For anything bigger than a small fix, open an issue first.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change. A problem in one toolkit belongs in that toolkit's
repository. Report a security problem in private, as [SECURITY.md](SECURITY.md) says.

### Run it from source

You need Linux or an Apple silicon Mac, Node 22.23.4 or later, pnpm 10, uv for the toolkits' engines, and Claude Code
installed and signed in.

```sh
pnpm install
pnpm start                    # opens the project you had open last, if any
pnpm start path/to/project    # opens that folder
```

`pnpm install` also fetches the toolkits that [`toolkits.lock.json`](toolkits.lock.json) pins into `toolkits/`.
`pnpm start` runs [`scripts/molda`](scripts/molda), which builds the app and the example toolkit when their sources
have changed.

## Licence

[Apache-2.0](LICENSE). See [NOTICE](NOTICE). MOLDA is not affiliated with Anthropic.
