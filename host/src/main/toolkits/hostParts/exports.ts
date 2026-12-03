// `host.exports`: what the person takes out of MOLDA from a build. A toolkit registers each export here; making the
// sets, keeping their record and pruning them is the app's (`main/exports/`).

import type { ExportDef, MainHost } from '@molda/sdk'
import { z, type ZodRawShape } from 'zod'
import type { ExportField } from '../../../shared/exports'
import type { PartContext } from './part'

/** An id of an export, which is part of its sets' folders' names. */
export const EXPORT_ID = /^[a-z][a-z0-9-]{0,39}$/
const MAX_NAME = 40

export interface HeldExport {
  def: ExportDef
  /** What the page draws for its options. */
  fields: ExportField[]
}

interface Property {
  type?: string
  enum?: unknown[]
  const?: unknown
  default?: unknown
  description?: string
  minimum?: number
  maximum?: number
}

/** A limit a person set: what zod says of any whole number is none. */
const limit = (value: number | undefined): number | undefined => (value === undefined || Math.abs(value) >= Number.MAX_SAFE_INTEGER ? undefined : value)

function fieldOf(exportId: string, name: string, property: Property): ExportField {
  const wrong = (): never => {
    throw new Error(`the option ${JSON.stringify(name)} of the export ${exportId} is a z.number(), a z.boolean() or a z.enum([...]), with .default(...) and .describe(label)`)
  }
  const { type, default: fallback, description: label } = property
  if (typeof label !== 'string' || label === '' || fallback === undefined || property.const !== undefined) return wrong()
  if (type === 'boolean' && typeof fallback === 'boolean') return { name, label, type: 'boolean', default: fallback }
  if ((type === 'number' || type === 'integer') && typeof fallback === 'number') {
    const min = limit(property.minimum)
    const max = limit(property.maximum)
    return { name, label, type: 'number', default: fallback, ...(type === 'integer' ? { integer: true } : {}), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }
  }
  const values = property.enum
  if (type === 'string' && typeof fallback === 'string' && values?.every((value) => typeof value === 'string')) {
    return { name, label, type: 'enum', default: fallback, values: values as string[] }
  }
  return wrong()
}

/** An export as it is held, or a throw that says what is wrong with it. Whether its kind is the toolkit's is not looked at. */
export function holdExport(def: ExportDef<any>): HeldExport {
  const { id, name, line, options, make, advice, pieces } = def
  if (typeof id !== 'string' || !EXPORT_ID.test(id)) throw new Error(`${JSON.stringify(id)} is no id of an export: small letters, digits and hyphens, a letter first`)
  if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_NAME) throw new Error(`the export ${id} needs a name of 1 to ${MAX_NAME} characters`)
  if (typeof line !== 'string' || line.trim() === '') throw new Error(`the export ${id} needs a line that says what it makes`)
  if (typeof make !== 'function') throw new Error(`the export ${id} needs a make`)
  if ((advice !== undefined && typeof advice !== 'function') || (pieces !== undefined && typeof pieces !== 'function')) throw new Error(`the advice and the pieces of the export ${id} are functions`)
  let properties: Record<string, Property>
  try {
    // A zod of the toolkit's own is known by what can be made of its schemas, not by their class.
    const shaped = z.toJSONSchema(z.strictObject(options as ZodRawShape), { io: 'input' }) as { properties?: Record<string, Property> }
    properties = shaped.properties ?? {}
  } catch {
    throw new Error(`the options of the export ${id} are a zod shape, and it was given something else`)
  }
  return { def: def as ExportDef, fields: Object.entries(properties).map(([key, property]) => fieldOf(id, key, property)) }
}

/** `held` is the toolkit's own, which goes with its host. */
export function exportsPart({ manifest, check }: PartContext, held: Map<string, HeldExport>): MainHost['exports'] {
  return {
    register: (def) => {
      check()
      const one = holdExport(def)
      if (!manifest.items.some((item) => item.kind === def.kind)) throw new Error(`toolkit.json does not list the item kind ${JSON.stringify(def.kind)}`)
      if (held.has(def.id)) throw new Error(`exports.register is called once for ${JSON.stringify(def.id)}`)
      held.set(def.id, one)
    }
  }
}
