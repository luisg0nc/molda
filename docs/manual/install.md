# Install MOLDA

On a Mac, go to [On macOS](#on-macos).

## What the AppImage needs

The AppImage mounts itself with FUSE, so your computer needs the `fusermount3` or `fusermount` program. It does not
need libfuse2.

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

1. Only MOLDA: an AppArmor profile for this AppImage, at /path/to/MOLDA-1.5.0-x86_64.AppImage. The profile names that
one path. If the file moves or gets another name, as a new version does, run these again with the new path.

```sh
sudo tee /etc/apparmor.d/molda >/dev/null <<'EOF'
abi <abi/4.0>,
include <tunables/global>

profile molda "/path/to/MOLDA-1.5.0-x86_64.AppImage" flags=(unconfined) {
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
one, the profile names the `molda` program in the folder you unpacked, such as `/path/to/MOLDA-1.5.0-x86_64/molda`.

### Require the sandbox

If you would rather not use MOLDA without the sandbox, close it and add this key to `~/.config/molda/config.json`
(`$XDG_CONFIG_HOME/molda/config.json` if you set that variable). Write `true` without quotes. If there is no file yet,
this is all it needs:

```json
{
  "requireSandbox": true
}
```

From then on, when the sandbox is off, MOLDA shows the words above in a dialog and quits. It prints them in the
terminal too. The window has no setting for this. If the file stops being valid JSON, MOLDA renames it and starts
without it, so after an edit check that no file named `config.json.bad-…` has appeared beside it.

## Docker or Podman in place of a toolkit's programs

A toolkit may offer its engine in a container image. Then you can use Docker or Podman instead of installing the
programs that toolkit needs, such as KiCad or CalculiX. Each toolkit's manual says whether it offers one.

You choose for each toolkit, on this computer. In the Toolkits room, under the toolkit, choose "In a container", then
press "Get the image". The button says about how much there is to download. MOLDA downloads nothing before that press.
If neither Docker nor Podman is found, the room says how to install one. Choose "On this computer" to go back.

The engine runs as you, so the files it writes in your project are yours. It sees the toolkit, the open project and
the toolkit's own folders, and has no network unless the toolkit needs it. This keeps things tidy, but it is not a
sandbox. It has not been tried on a Mac yet.

## On macOS

MOLDA on a Mac is a preview: "built and smoke-tested by CI; a chat with Claude was not tried on a Mac".

It runs on Apple silicon Macs with macOS 13 or later. An Intel Mac cannot run it.

### Download it

From the [latest release](https://github.com/luisg0nc/molda/releases/latest), take `MOLDA-1.5.0-arm64.dmg` and
`SHA256SUMS`. `MOLDA-1.5.0-arm64.zip` is the same app, if you prefer a zip. In the folder you downloaded to, print the
hash of the file you took, and the release's hashes for the Mac files (if you took the zip, put its name in the first
command):

```sh
shasum -a 256 MOLDA-1.5.0-arm64.dmg
grep arm64 SHA256SUMS
```

The hash has to be the same as the one on your file's line. If they differ, delete the file and download it again.

Open the disk image and drag MOLDA into Applications, or unzip the zip and move MOLDA there. Move it before you start
it for the first time.

### Open it the first time

The app is signed ad hoc and Apple has not notarized it, so macOS stops it the first time.

1. Open MOLDA from Applications. macOS warns you and doesn't open it. Close the warning without moving MOLDA to the
   Trash.
2. Choose Apple menu, System Settings, then Privacy & Security, and scroll down to Security.
3. Press "Open Anyway". The button is there for about an hour after you tried to open the app.
4. Confirm that you want to open it, with your login password if macOS asks.

From then on it opens as any app does. On macOS 15 and later, holding Control while you click the app no longer gets
you past the warning. Apple describes these steps in
[Safely open apps on your Mac](https://support.apple.com/en-us/102445).

If you'd rather use the Terminal, this takes off the mark macOS puts on a download, for MOLDA alone. Do it only for a
download whose hash you checked:

```sh
xattr -dr com.apple.quarantine /Applications/MOLDA.app
```

### What you install

uv, torno, pino, limite, tunel and guia come inside the app. tunel was not run on a Mac. You bring these:

- [Claude Code](https://code.claude.com/docs), installed and signed in with your own account.
- For pino, KiCad 10, with [Homebrew](https://brew.sh):

  ```sh
  brew install --cask kicad
  ```

- For limite, CalculiX. Homebrew has no formula for it, so it comes from conda-forge, by way of micromamba:

  ```sh
  brew install micromamba
  micromamba create --yes --prefix "$HOME/.local/share/calculix" --channel conda-forge calculix=2.24
  mkdir -p ~/.local/bin
  ln -s "$HOME/.local/share/calculix/bin/ccx" ~/.local/bin/ccx
  ~/.local/bin/ccx -v
  ```

  The last command prints "This is Version 2.24". CalculiX gets an environment of its own, and limite finds the linked
  `ccx` with no environment activated.

torno and guia need nothing from you. If MOLDA was open while you installed any of these, quit it and open it again.

On a Mac with 8 GB of memory a torno part builds, but trying other values beside it may be refused until you close a
project. torno wants about 4 GiB free for that.

### Where MOLDA keeps its files

| Folder | What it holds |
|---|---|
| `~/Library/Application Support/MOLDA` | Your settings in `config.json`, the toolkits you add, the toolkits' environments and the shelf, unless you chose another folder for it |
| `~/Library/Caches/MOLDA` | What can be deleted with no loss, such as downloads and pictures that are made again |

What belongs to a project stays in its folder, under `.molda/`.
