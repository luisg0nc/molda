// What carrying refs to a new build asks of a toolkit's host: the `refs` of a requirement check, held as the check is
// registered. A kind's `carry` is held with its kind, by `items.registerKind`.

import type { RequirementCheckDef } from '@molda/sdk'

/** The wrappers of a schema that leave what it takes as it is, or add that it may be left out. */
const AROUND = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'nonoptional', 'catch'])

/** What a zod schema says of itself. The toolkit may bring a zod of its own, so a schema is read and not matched by class. */
interface Said {
  _zod?: { def?: { type?: string; innerType?: unknown; element?: unknown } }
}

/** What a schema says it is, past its wrappers. */
function unwrapped(schema: unknown): NonNullable<NonNullable<Said['_zod']>['def']> {
  const def = (schema as Said | undefined)?._zod?.def ?? {}
  return def.type !== undefined && AROUND.has(def.type) ? unwrapped(def.innerType) : def
}

/** Whether a schema takes one ref, which is a string, or a list of them. */
function takesRefs(schema: unknown): boolean {
  const { type, element } = unwrapped(schema)
  return type === 'string' || (type === 'array' && unwrapped(element).type === 'string')
}

/** Throws for `refs` that cannot be taken, and the check is then not registered. */
export function checkRefs({ id, input, refs }: Pick<RequirementCheckDef, 'id' | 'input' | 'refs'>): void {
  if (refs === undefined) return
  if (!Array.isArray(refs) || !refs.every((key) => typeof key === 'string')) throw new Error('refs is a list of keys of the input')
  const wrong = refs.find((key) => !Object.hasOwn(input, key) || !takesRefs(input[key]))
  if (wrong !== undefined) throw new Error(`refs names "${wrong}", which the input of ${id} does not have as a ref or a list of refs`)
}
