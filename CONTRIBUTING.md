# Contributing to MOLDA

Thank you for helping. [MOLDA's site](https://molda.luisg.me) says what it is for.

## Bugs and ideas

Open an issue and fill in the form. A security problem is different: report it in private, as
[SECURITY.md](SECURITY.md) says. A problem in one toolkit belongs in that toolkit's repository.

## Pull requests

For anything bigger than a small fix, open an issue first, so that we can agree on it before you spend the time.

1. Make your branch from `dev` and open the pull request into `dev`. `main` holds the last release. Dependabot's
   version updates go into `dev` too. Its security updates go to the default branch.
2. You need Node 22.23.4 or later and pnpm. Use pnpm, never npm.
3. Run these from the repository's root before you open the pull request:

   ```sh
   pnpm install
   pnpm test
   pnpm typecheck
   bash .claude/hooks/guard-bash.test.sh
   pnpm test:e2e     # builds the app and tests it in a hidden window
   ```

4. Add a test for what you change. Tests never run the real `claude` command: they use the stand-in agent.
5. If you change a dependency, commit the lock file with it. Leave `three` and `@types/three` as they are: the version
   of three.js that MOLDA hands to toolkits is part of the SDK's contract.

[CLAUDE.md](CLAUDE.md) lists the rules the code keeps to, for people as much as for agents. Those of one part of the
app are in [.claude/rules](.claude/rules), and CLAUDE.md says which file holds what. To write a toolkit, read
[the guide](docs/toolkits.md). A toolkit has its own repository.

## Licence and conduct

What you contribute is under the [Apache-2.0 licence](LICENSE), like the rest of MOLDA. If you copy code from another
project, say so in the pull request, with its licence. Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
