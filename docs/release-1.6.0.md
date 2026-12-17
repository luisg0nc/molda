# MOLDA 1.6.0

MOLDA 1.6.0 lets you cut, measure and pull apart anything in the 3D view, whichever toolkit made it. MOLDA is a desktop
workbench where an AI coding agent, Claude Code, builds things with toolkits. On Apple silicon Macs it is still a
preview: "built and smoke-tested by CI; a chat with Claude was not tried on a Mac".

## What's in it

- MOLDA 1.6.0 for x86-64 Linux, and as a preview for Apple silicon Macs with macOS 13 or later. An Intel Mac cannot run
  it.
- torno 1.4.0 for parts, written in Python with build123d.
- pino 1.3.0 for circuit boards, written in Python and built with KiCad.
- limite 1.3.1 for strength checks of torno parts, meshed with gmsh and solved with CalculiX.
- tunel 0.4.1 for flow studies of torno parts, meshed with gmsh and solved by OpenFOAM. It is still early.
- guia 0.1.1 for a project's booklet. It is still early too.
- uv, which makes each Python environment.

You bring [Claude Code](https://code.claude.com/docs), installed and signed in with your own account. pino also needs
KiCad 10 with its symbol and footprint libraries, limite needs CalculiX 2.20 or later, and tunel needs ESI's OpenFOAM
v2406 or later. On x86-64 Linux, Docker or Podman can stand in for each of those, with the images 1.2.0 used.

## What changed since 1.5.0

Three tools are new in the bar on the left of the 3D view. They work on each item and in the Assembly, also across items
from different toolkits. Each opens a strip of controls at the foot of the view.

### Section (`S`)

Cuts the view along X, Y or Z. Drag the arrow on the model, drag the needle on the ruler, or type a place. The ruler has
a bar for each part, or for each item in the Assembly, which shows where it begins and ends. Press a bar to leave that
one whole. Cut faces are filled with a hatch in the part's colour. Where a mesh has gaps, only the outline is drawn.

### Measure (`M`)

Press a round face for its diameter, or two faces for the distance or the angle between them. Press one flat face and
"Wall here" gives the thickness behind that point. After a new build, each size is measured again.

A size with `≈` was read from the mesh. Without it, the size came from the toolkit's exact geometry, which torno 1.4.0
gives for its flat and cylindrical faces.

"Keep as a requirement" puts a size in the brief with a target and a tolerance. torno checks a size of one part after
each good build. MOLDA tells you first if nothing will check the one you are keeping.

### Explode (`E`)

Pulls things apart from the middle or along one axis. In the Assembly it moves the items, and on an item's page the
parts. With Section on too, each part is cut where it was and then moved.

### With Claude

When Claude looks at the view, it sees your cut and what you pulled apart, and is told the sizes you took. If Claude cuts
an item to show you something, that cut takes the place of yours.

### torno 1.4.0

torno's own Section, Measure and Explode buttons are gone, since MOLDA has them now. Layout stays.

### For toolkit authors

The SDK is 1.5.0, with two additions. `surface` on a kind says what face a ref is, which makes sizes on it exact.
`fromSize` on a requirement check takes a size the person keeps. Every toolkit written for 1.0 to 1.4 works as it is, but
`S`, `M` and `E` are now MOLDA's own keys in a 3D view, so a scene tool that asks for one of them has no key.

### Not checked

- The new tools were not tried by hand on a Mac.

## The files

| File | What it is |
|---|---|
| `MOLDA-1.6.0-x86_64.AppImage` | Linux: the app in one file |
| `MOLDA-1.6.0-x86_64.tar.gz` | Linux: the same app as a folder to unpack, for when the AppImage won't start |
| `MOLDA-1.6.0-arm64.dmg` | Apple silicon Mac: a disk image with the app |
| `MOLDA-1.6.0-arm64.zip` | Apple silicon Mac: the same app as a zip |
| `SHA256SUMS` | The SHA-256 of each of the four, which is also at the end of these notes |

## On Linux

In the folder you downloaded to, check what you took:

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Then start the AppImage:

```sh
chmod +x MOLDA-1.6.0-x86_64.AppImage
./MOLDA-1.6.0-x86_64.AppImage
```

Or unpack the `.tar.gz` and start the program in it:

```sh
tar -xzf MOLDA-1.6.0-x86_64.tar.gz
./MOLDA-1.6.0-x86_64/molda
```

The AppImage doesn't need libfuse2, which recent Ubuntu leaves out. It does need the `fusermount3` or `fusermount`
program. On a computer that restricts user namespaces, as Ubuntu 23.10 and later do, the AppImage starts with the
window's sandbox off and says so, and the `.tar.gz` refuses to start. The last sections say what to do.

## On a Mac

Check the file you took, the dmg or the zip (for the zip, put its name in the first command). Its hash has to be the
same as the one on its line of `SHA256SUMS`:

```sh
shasum -a 256 MOLDA-1.6.0-arm64.dmg
grep arm64 SHA256SUMS
```

Move MOLDA into Applications before you start it. The app is signed ad hoc and Apple has not notarized it, so macOS
stops it the first time. Try to open it, then choose System Settings, Privacy & Security, and press "Open Anyway". On
macOS 15 and later, holding Control while you click the app no longer gets you past the warning. In the Terminal, this
does the same for MOLDA alone:

```sh
xattr -dr com.apple.quarantine /Applications/MOLDA.app
```

For pino, install KiCad 10 with `brew install --cask kicad`. For limite, CalculiX comes from conda-forge, and the
manual has the commands. guia needs nothing. tunel was not run on a Mac. On a Mac with 8 GB of memory a torno part
builds, but trying other values beside it may be refused until you close a project. torno wants about 4 GiB free for
that.

[The manual](https://molda.luisg.me/install/#on-macos) has each step, and where MOLDA keeps its files.

## First setup

The first time, open the Toolkits room and press "Make it now" under each toolkit you want. It needs the network.
torno's setup downloads about 900 MB. guia has no setup.

## The window's sandbox is off on this computer

This section and what is under it are for Linux. On a Mac, MOLDA doesn't say this and doesn't read `requireSandbox`.

MOLDA says this each time it starts with the sandbox of its window off. The AppImage turns the sandbox off by itself
on a computer where it can't make a user namespace. The notice has "How to turn it on", and this is what it says. In
the app, the path is your own file's. Here, put yours where it says `/path/to/`.

The sandbox keeps what runs in MOLDA's window, toolkits' views too, apart from the rest of your computer. On Ubuntu
23.10 and later, the usual cause is that AppArmor stops programs from making user namespaces. The first way below
allows that for MOLDA alone, the second for every program. Both need sudo, so MOLDA runs neither. Run one yourself,
then close MOLDA and start it again. If you turned the sandbox off yourself with --no-sandbox or
ELECTRON_DISABLE_SANDBOX, take that away instead.

1. Only MOLDA: an AppArmor profile for this AppImage, at /path/to/MOLDA-1.6.0-x86_64.AppImage. The profile names that
one path. If the file moves or gets another name, as a new version does, run these again with the new path.

```sh
sudo tee /etc/apparmor.d/molda >/dev/null <<'EOF'
abi <abi/4.0>,
include <tunables/global>

profile molda "/path/to/MOLDA-1.6.0-x86_64.AppImage" flags=(unconfined) {
  userns,
}
EOF
sudo apparmor_parser -r /etc/apparmor.d/molda
```

If your path has any of `\ " * ? [ ] { } ^`, copy the commands from the notice instead. It marks those characters so
that AppArmor reads them as part of the name.

2. Every program: a sysctl. This one is system-wide. Any program on your computer can then make user namespaces, which
Ubuntu restricts for safety. To undo it, delete the file and restart the computer.

```sh
echo 'kernel.apparmor_restrict_unprivileged_userns=0' | sudo tee /etc/sysctl.d/60-molda-userns.conf
sudo sysctl --system
```

### The .tar.gz refuses to start

The `.tar.gz` has no launcher script, so nothing adds `--no-sandbox` for you. Where the sandbox can't be set up, the
window's engine, Chromium, stops before any of MOLDA runs, because it won't go on without a sandbox unless it is told
to. It prints an error in the terminal, and you get no window and no notice. The same two ways fix it. For the first
one, the profile names the `molda` program in the folder you unpacked, such as `/path/to/MOLDA-1.6.0-x86_64/molda`.

### Require the sandbox

If you would rather not use MOLDA without the sandbox, close it and add `"requireSandbox": true` to
`~/.config/molda/config.json` (`$XDG_CONFIG_HOME/molda/config.json` if you set that variable). From then on, when the
sandbox is off, MOLDA shows the words above in a dialog and quits. The window has no setting for this. The install page
says more.
