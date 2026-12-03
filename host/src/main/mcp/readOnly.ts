// The tools of the host's that only read: with `build_wait`, which waits and changes nothing, the only ones a
// toolkit's sub-agent may be given (`src/toolkitAgents.test.ts` holds those that come with MOLDA to it). A sub-agent
// does not see the conversation, so nothing here writes the brief, the links or the items, or moves what the person
// sees.

export const READ_ONLY_HOST_TOOLS = [
  'project',
  'describe',
  'builds',
  'jobs',
  'compare',
  'marks',
  'brief',
  'look',
  'build_sources',
  'exports',
  'shelf',
  'library'
] as const
