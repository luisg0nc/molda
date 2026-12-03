# Security policy

## Report a problem

Report it in private. Open this repository's Security tab and press "Report a vulnerability", or go straight to
[the form](https://github.com/luisg0nc/{{name}}/security/advisories/new). Please don't open a public issue, a pull
request or a discussion about it.

Say what someone could do with the problem, how to make it happen, and which version you used.

## Versions that get fixes

Only the newest release.

## What counts

MOLDA runs an AI coding agent on your computer and loads toolkits. A toolkit is trusted code: it runs with your
rights and MOLDA doesn't sandbox it. So what a toolkit you added can do is not a vulnerability.

These are examples of what is one:

- opening a project folder, or adding a file to it, makes MOLDA run code or write files you didn't agree to;
- another program or a web page reaches MOLDA's local server without the session's token;
- MOLDA does something for the agent that the chat's permission mode should have stopped or asked about.

A problem in one toolkit goes to that toolkit's repository.

## Checks on this repository

- CodeQL scans the code through GitHub's default setup, so there is no CodeQL workflow file here.
- Dependabot raises alerts and opens pull requests for dependencies.
- Dependency review runs on each pull request.
- Secret scanning and push protection are on.
