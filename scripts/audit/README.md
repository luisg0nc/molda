# The audit

Run this on a repository before it goes public. It reads every object reachable from every ref, so a file that was
deleted long ago is searched too. It prints a report to stdout and writes nothing.

```sh
MOLDA_AUDIT_WORDS=<your words file> node scripts/audit/audit.mjs <repo> [--forbid <path>]... [--expect <word>]...
```

From this repository, `pnpm run audit <repo>` does the same. Write `run`: `pnpm audit` alone is pnpm's own check of
dependencies.

| Exit | Meaning |
|---|---|
| 0 | No finding |
| 1 | Findings |
| 2 | It could not audit: not a git repository, no commit, a shallow clone, a words file it cannot use, or a gitleaks that failed |

## The words file

`MOLDA_AUDIT_WORDS` names a file of your own words, one to a line: your name, the names of your computers, of your
network and its addresses, of your employer, your email addresses. Keep it outside every git repository. The audit
refuses one that is inside a repository.

A word is found anywhere, inside a longer word too, in any case. A very short word will be found in many places. Every
line that is not empty is a word, so the file has no comments. A word's number in the report is its line in the file.

Without `MOLDA_AUDIT_WORDS` only the generic patterns are searched, and the report says `Personal words: NOT SEARCHED`.
An exit of 0 then says nothing about your words, so read that line.

## What is searched

- The contents of every file, binary ones too: your words, home paths, private IPv4 addresses, hostnames ending in
  `.local` or `.lan`, email addresses that are not expected, private key headers, and the shapes of GitHub, `sk-`, AWS
  and Slack tokens (`patterns.mjs`).
  What ends in two letters that are no country's top-level domain is no email address: a video's compressed picture
  makes such a run by chance.
- Commit messages, tag messages, the names and addresses of authors, committers and taggers, ref names, and the names of
  files and folders, with the same patterns.
- Every path any commit held, against `.env*`, `*.pem`, `*.key`, `credentials*` and each `--forbid`. A `--forbid` is a
  path from the repository's root, and covers all that is under it.
- [gitleaks](https://github.com/gitleaks/gitleaks), when it is on `PATH`, as
  `gitleaks git --log-opts=--all --no-banner --redact`. Without it the report says it was not run. It follows the
  repository's own `.gitleaks.toml` and `.gitleaksignore`, if there are any, and the report prints them under the
  gitleaks line, so read there what was let through. They are read from the folder, as gitleaks reads them, and the
  report says when HEAD does not commit one so. `GITLEAKS_CONFIG`, `GITLEAKS_CONFIG_TOML` and a `.gitleaksignore` in
  the folder you run from are kept from it. A `gitleaks:allow` comment on a line of a file lets that line through too,
  and the report does not list those.

`--expect` names an address that may be in the repository. It takes a whole address, a domain written `@domain`, or a
GitHub login. A login expects that login's `users.noreply.github.com` address and no other, so a personal address that
holds your login is still a finding. It applies to email addresses only.

The report also lists every picture, video and PDF ever committed, and every blob over 1 MiB. They are not findings and
do not change the exit code. Look at each one yourself, since a search of text cannot read a picture.

## Reading the report

The report is made to be pasted. It never holds the text that matched: it gives the kind and the place, and covers any
part of a path or a ref's name that would match (`[word 3]`, `[home path]`). To see what a line points at:

```sh
git -C <repo> cat-file -p <blob or commit>
git -C <repo> log -1 --format='%an <%ae> | %cn <%ce>' <commit>
```

A file's versions share one line, with the lines of the first version that matched. Each address that was not expected
has a number of its own, with one line for each role it has.

## What it cannot see

- Text that is compressed or encoded inside a file: an archive, a PDF, a compressed chunk of a picture, base64.
- A commit's or a tag's signature, which is left out on purpose.
- What is not committed, and objects no ref reaches. A push sends neither. Audit the repository you will push from,
  after its last commit.
- Pull requests, issues and anything else that is kept on a server and not in the repository.

## The public candidate

```sh
MOLDA_AUDIT_WORDS=<your words file> bash scripts/audit/public-candidate.sh <out> [<ref>]
```

Run it from the checkout that has `<ref>`, which defaults to `dev`. It makes a new repository in `<out>` with one commit,
`MOLDA 1.0.0`, on `main`: the ref's tree without `docs/superpowers/` and `.superpowers/`. It writes and edits no file,
so the ref's `toolkits.lock.json` must be the empty one, `{ "format": 1, "toolkits": {} }`; with any other it makes
nothing and exits 2. It prints the commit's hash, then audits it, with both folders as `--forbid` and the public owner
as `--expect`, and exits as the audit does. A finding is fixed on the ref, and the candidate is made again. It always
squashes, adds no remote and pushes nothing. The commit carries the name and address git has for you.

## The plans' repository

```sh
bash scripts/audit/plans-repo.sh <out>
```

It makes a new repository in `<out>` with one commit on `main` that imports the checkout's `docs/superpowers/`, its
files at the root, and prints the commit's hash and the number of files. It refuses while a plan is not committed:
`.gitignore` names the folder, so a new one takes `git add -f`.

For both, `<out>` must not be there yet, or be an empty folder, and it is outside the checkout.

## Tests

```sh
node --test scripts/audit/audit.test.mjs scripts/audit/no-plans.test.mjs
```

The first makes its own repositories in a temporary folder, for the audit and for both scripts. gitleaks is stood in
for by a script. The second holds this checkout, as the candidate would take it: nothing needs a plan, and the
community files are there.
