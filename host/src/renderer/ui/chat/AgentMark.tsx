// What stands at the top of the chat for the agent it runs. The picture is Claude Code's pixel mark, which is
// Anthropic's (`NOTICE`): a picture of its own colour, never tinted and never a state. For another picture, name another
// file here; for the words alone, return NAME.
import mark from '../../assets/claude-code-mark.svg'

const NAME = 'Claude Code'

/** `replaced`: the command of the agent is not Claude Code's own; null while main has not said, when it may be. */
export function AgentMark({ replaced }: { replaced: boolean | null }) {
  return replaced === false ? <img className="agent-mark" src={mark} alt={NAME} title={NAME} /> : <>{NAME}</>
}
