// @molda/sdk: the contract between the app and a toolkit.
//
// From 1.0 the SDK follows semver: a host of 1.y loads every toolkit whose range a 1.y satisfies. A removal or a change
// of meaning is 2.0. The three.js version a host hands over (`THREE_VERSION`) is part of the major version, and so is
// zod 4: the host reads the shapes a toolkit makes with its own copy of it. A toolkit's zod is 4.1.13 or later, below
// which the host cannot read what `.describe()` says.
// The contract is what this package exports with what its doc comments promise, and what the guide to writing a toolkit
// says.
//
// What a 1.y may do, so a toolkit is written to take it:
// - Add members to what a toolkit is handed, optional members to what a toolkit gives, and fields to records. A toolkit
//   finds what was added by testing that it is there.
// - Add a member to a union the host hands a toolkit: `BuildState.status`, `EntryKind`, `EntryScope`, the `test` of an
//   `EntryCheck`, `Verdict.state`, a mark's `kind` and `status`, `Selection.from`, the `type` of an entry's reference,
//   the `state` of its question, the `why` of `KindDef.forget`, the marking tool of `ViewContext.tool`, the `type`
//   of a `LayerPointer`, `BuildCause.by`, the `in` of a `MarkAnchor`, the `severity` of a `BuildProblem` as a toolkit
//   is handed it back and the `measure` of a `MeasuredSize`. A toolkit passes over one it does not know, and never treats
//   such a list as closed.
// - Loosen a limit, never tighten one: a time limit may grow, a size or a count that is accepted may grow, and what the
//   host keeps of a text may grow.
// - Change words that are for a person to read, such as those of a refusal, a problem or a warning.
//
// The window side is `@molda/sdk/ui`: it needs the DOM's types and three.js's, and nothing here does.

export * from './common'
export * from './containerChecks'
export * from './manifest'
export * from './version'
export type * from './main'
