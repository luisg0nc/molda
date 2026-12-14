// A toolkit's manifest, the `toolkit.json` at the root of its folder: what it is, before any of its code runs.
//
// No path in it may lead out of the toolkit's folder: each is relative, written with `/`, with no "..". A key that is
// not in these types is no problem: the host leaves it out and warns (`parseManifest`).

import { valid, validRange } from 'semver'
import { z } from 'zod'

/** The files of one drawing: SVG files inside the toolkit, by paths that end in `.svg`. */
export interface IconFiles {
  /** The drawing. The host draws this one in both themes. */
  light: string
}

/**
 * A toolkit's logo, in its own colours. `light` is drawn large, and `small`, when there is one, at 16 to 20 px; with no
 * `small` the host scales the large drawing down. The host shows each file as an image, never as markup in the page, so
 * no script in it runs, it loads nothing and the app's CSS does not reach it. It never tints or dims one to show a
 * state, and writes the toolkit's name beside it or gives it as the logo's accessible name. The host takes a file only
 * if it is a regular file inside the toolkit's folder, wherever its links lead, under 64 KB, that starts as an SVG.
 */
export interface ToolkitIcon extends IconFiles {
  small?: IconFiles
}

export interface ToolkitManifest {
  /**
   * 2 to 31 small letters, digits and hyphens, a letter first, and none of the names the host keeps: `molda`, `builds`,
   * `history`, `brief`, `brief-state`, `chat`, `exports`, `marks`, `pictures` and `session`. No 1.y keeps another from
   * toolkits: a folder or a file the host adds under `.molda/` in a 1.y has a name no toolkit id can be, with an
   * underscore first. It names the toolkit's folder in a project (`.molda/<id>/`), its folder in this computer's cache, and its Python
   * environment, and it begins the names of its tools, skills and sub-agents. One toolkit is loaded for an id: any
   * other with the same one is listed with that as its problem.
   */
  id: string
  /** 1 to 40 characters on one line, as the person reads it. */
  name: string
  /** The toolkit's own version, in semver. */
  version: string
  /**
   * The semver range of SDK versions the toolkit works with, such as `^1.0.0`. The host loads the toolkit only if its
   * own SDK version satisfies the range; otherwise it lists it as failed, saying both, and runs none of its code.
   */
  sdk: string
  /** 1 to 140 characters on one line. The agent reads it, and may read it cut short when many toolkits are loaded. */
  description: string
  /**
   * The kinds of item the toolkit owns, each once; may be empty. A kind is small letters, digits and hyphens, a letter
   * first, and its name is 1 to 40 characters on one line. The host refuses to register a kind that is not here.
   */
  items: Array<{ kind: string; name: string }>
  /**
   * The ids of the toolkits it needs, each once and never its own; may be empty. The host starts each of them before
   * this one. While one is missing or did not load, or they go round in a circle, this toolkit is blocked and none of
   * its code runs; one that is unloaded stops this one too. `MainHost.use` answers for these ids and no other.
   */
  dependsOn: string[]
  /**
   * A new project starts with the toolkit switched off, and the person switches it on where they want it (SDK 1.4). It
   * matters for a toolkit that comes with MOLDA, since one the person added starts off anyway. With none, or `false`, one
   * that comes with MOLDA starts on when it is ready. A host before 1.4 leaves the key out with a warning.
   */
  startsOff?: boolean
  /**
   * The ES module that runs in the app's main process, a file inside the toolkit, such as `dist/main.js`
   * (`ToolkitMain`). It has to be one bundled file, since a reload reads only it again. A file that is a link to one
   * outside the toolkit fails the load.
   */
  main?: string
  /**
   * The ES module that runs in the app's window, a file inside the toolkit, such as `dist/ui.js` (`ToolkitUi`). The host
   * loads it over a protocol of its own from the toolkit's folder, once the main side has loaded.
   */
  ui?: string
  /**
   * The views the UI module draws of an item; empty when the manifest has none. A view's id follows the kind rule and is
   * not `scene` (the host's own 3D view), its kind is one `items` lists, each id is there once for a kind, and its name
   * is 1 to 40 characters on one line. A UI module that registers a view not listed here fails as a whole.
   */
  views: Array<{ id: string; kind: string; name: string }>
  /** The panels the UI module draws beside an item's view, by the rules of `views`; empty when the manifest has none. */
  panels: Array<{ id: string; kind: string; name: string }>
  /**
   * A folder inside the toolkit that holds one folder for each skill, each with a `SKILL.md`. A session that starts
   * with the toolkit switched on is given a copy of each, named `<id>-<its folder>`. Only plain files and folders are
   * copied, no link is followed, and nothing is installed in the person's own agent.
   */
  skill?: string
  /**
   * A folder inside the toolkit of sub-agent files, one `<name>.md` each, with YAML frontmatter and, under it, the
   * system prompt. A session that starts with the toolkit switched on has each as `molda:<id>:<name>`. The frontmatter
   * has `name` (the file's own, 2 to 31 characters), `description` (1 to 300 characters on one line) and `model`, and
   * may have `effort`, `maxTurns`, `tools`, `disallowedTools` and `skills`. A file with any other field, or that
   * breaks a rule, is left out with why, and the toolkit loads all the same.
   */
  agents?: string
  /**
   * The toolkit's logo. A bad one is a warning and never a problem: a drawing that is no good is left out, with a bad
   * `light` taking the whole set it is in with it, and the host draws the toolkit's initial where it has no logo.
   */
  icon?: ToolkitIcon
  /**
   * The image the toolkit's engine may run in, on a computer where the person chose that for it (SDK 1.2). With none, or
   * none for this computer's platform, its engine runs on this computer alone, as it always did.
   */
  container?: ToolkitContainer
}

/** The platforms an engine's image may be made for: a Linux on either processor, which a Mac's runtime runs too. */
export type ContainerPlatform = 'linux/amd64' | 'linux/arm64'

/**
 * An engine's image, which carries its Python environment at `/opt/venv` and the programs it runs, and never its own
 * source: the host mounts the toolkit's folder and runs the engine from there. The host only ever pulls and runs
 * `image@digest`, never a tag, and only after the person's press.
 */
export interface ToolkitContainer {
  /** Its registry address with no tag and no digest, small letters, such as `ghcr.io/someone/example-engine`. */
  image: string
  /** The digest of the image for each platform it is made for, `sha256:` and 64 small hex digits; one at least. */
  digests: Partial<Record<ContainerPlatform, string>>
  /** Whether the engine may reach the network; it may not when left out. */
  network?: boolean
  /** The shared memory the engine needs, such as `1g`: a whole number of `k`, `m` or `g`, at most `4g`. */
  shm?: string
  /**
   * About how many megabytes a pull of the image downloads, a whole number from 1 to 20000, which the toolkit's release
   * writes beside the digests. The person is told it before they press to get the image; without it they are told no size.
   */
  megabytes?: number
}

const ID = /^[a-z][a-z0-9-]{1,30}$/
/**
 * The app's own name, and the names of what it keeps in `<project>/.molda/`, where a toolkit's folder is named by its
 * id: folders, and files without their ending. No name is added here in a 1.y: what the host adds there has a name no
 * id can be, with an underscore first.
 */
const RESERVED_IDS = ['molda', 'builds', 'history', 'brief', 'brief-state', 'chat', 'exports', 'marks', 'pictures', 'session']
const KIND = /^[a-z][a-z0-9-]*$/
/** The host's own view of an item, which no toolkit's view may be named. */
const SCENE_VIEW = 'scene'

const isId = (value: string): boolean => ID.test(value) && !RESERVED_IDS.includes(value)

/** A run of what ends a line: a newline, a return, and Unicode's line and paragraph separators. */
const LINE_BREAKS = /[\n\r\p{Zl}\p{Zp}]+/u

const isLine = (value: string, longest: number): boolean =>
  value.trim() !== '' && value.length <= longest && !LINE_BREAKS.test(value)

/** semver's `valid` also takes a leading `v` and spaces around. */
const isVersion = (value: string): boolean => /^\d/.test(value) && value === value.trim() && valid(value) !== null

/** semver reads an empty range as any version. */
const isRange = (value: string): boolean => value.trim() !== '' && validRange(value) !== null

/** A relative path, written with `/`, that names something under the toolkit's folder: not the folder, nothing outside. */
function isInside(path: string): boolean {
  if (/[\\\0]/.test(path) || /^(\/|[A-Za-z]:)/.test(path)) return false
  const parts = path.split('/')
  return !parts.includes('..') && parts.some((part) => part !== '' && part !== '.')
}

const isFileInside = (path: string): boolean => isInside(path) && !/\/\.?$/.test(path)

/** A string that fits `rule`. Whatever is wrong with it, it is one problem, which says what it must be. */
const text = (rule: (value: string) => boolean, must: string) => z.string({ error: must }).refine(rule, { error: must })

/** The first value that is there twice. */
const repeated = (values: string[]): string | undefined => values.find((value, i) => values.indexOf(value) !== i)

const ID_MUST = `must be 2 to 31 small letters, digits or hyphens, a letter first, and not ${RESERVED_IDS.map((id) => `"${id}"`).join(', ')}`

const FILE_MUST = 'must be the relative path of a file inside the toolkit, with / and no ".."'

const item = z.object(
  {
    kind: text((v) => KIND.test(v), 'must be small letters, digits or hyphens, a letter first'),
    name: text((v) => isLine(v, 40), 'must be 1 to 40 characters on one line')
  },
  { error: 'must be an object with a kind and a name' }
)

const LISTED_MUST = 'must be a kind this toolkit lists'

/** A view, or a panel: what the UI module draws of an item. */
const drawn = z.object(
  {
    id: text((v) => KIND.test(v), 'must be small letters, digits or hyphens, a letter first').refine((v) => v !== SCENE_VIEW, {
      error: `must not be "${SCENE_VIEW}", which is the host's`
    }),
    // Whether `items` lists it is looked for in the value itself, below.
    kind: z.string({ error: LISTED_MUST }),
    name: text((v) => isLine(v, 40), 'must be 1 to 40 characters on one line')
  },
  { error: 'must be an object with an id, a kind and a name' }
)

/** The `views` or the `panels`, which may be left out. */
const drawnList = z
  .array(drawn, { error: 'must be a list, which may be empty' })
  .superRefine((list, ctx) => {
    // Neither part has a `/`, so the two joined name one pair.
    const twice = repeated(list.map((one) => `${one.kind}/${one.id}`))
    if (twice !== undefined) ctx.addIssue({ code: 'custom', message: `has "${twice}" twice` })
  })
  .default([])

/** One line for each view or panel whose kind is a string that `items` does not list. Nothing to say if either is no list. */
function unlistedKinds(items: unknown, field: 'views' | 'panels', list: unknown): string[] {
  if (!Array.isArray(items) || !Array.isArray(list)) return []
  const listed = new Set<unknown>(items.map((i) => (i as { kind?: unknown } | null)?.kind))
  return list.flatMap((one, i) => {
    const kind = (one as { kind?: unknown } | null)?.kind
    return typeof kind === 'string' && !listed.has(kind) ? [`${field}[${i}].kind ${LISTED_MUST}`] : []
  })
}

const PLATFORMS: readonly ContainerPlatform[] = ['linux/amd64', 'linux/arm64']
/** A path's part in a registry's address: small letters and digits, joined by one `.` or `_`, two `_`, or hyphens. */
const IMAGE_PART = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*'
/** A registry (a host with a dot, or `localhost`, and a port if any) and a path under it, with no tag and no digest. */
const IMAGE = new RegExp(`^(?:localhost|[a-z0-9-]+(?:\\.[a-z0-9-]+)+)(?::\\d{1,5})?(?:/${IMAGE_PART})+$`)
const DIGEST = /^sha256:[0-9a-f]{64}$/
const SHM = /^([1-9]\d{0,9})([kmg])$/
const MOST_SHM = 4 * 1024 ** 3
const SHM_UNITS = { k: 1024, m: 1024 ** 2, g: 1024 ** 3 }

const isShm = (value: string): boolean => {
  const [, count, unit] = SHM.exec(value) ?? []
  return count !== undefined && Number(count) * SHM_UNITS[unit as keyof typeof SHM_UNITS] <= MOST_SHM
}

const container = z.object(
  {
    image: text((v) => v.length <= 255 && IMAGE.test(v), 'must be a registry address with no tag or digest, in small letters, such as ghcr.io/someone/engine'),
    digests: z
      .record(z.string(), z.unknown(), { error: 'must be an object of platforms and their digests' })
      .superRefine((digests, ctx) => {
        const entries = Object.entries(digests)
        if (entries.length === 0) ctx.addIssue({ code: 'custom', message: `must name the digest of one platform at least, of ${PLATFORMS.join(' or ')}` })
        for (const [platform, digest] of entries) {
          if (!PLATFORMS.includes(platform as ContainerPlatform)) ctx.addIssue({ code: 'custom', message: `has ${JSON.stringify(platform.split(LINE_BREAKS).join(' '))}, which is not ${PLATFORMS.join(' or ')}` })
          else if (typeof digest !== 'string' || !DIGEST.test(digest)) ctx.addIssue({ code: 'custom', message: `has a digest for ${platform} that is not sha256: and 64 small hex digits` })
        }
      })
      .transform((digests) => digests as Partial<Record<ContainerPlatform, string>>),
    network: z.boolean({ error: 'must be true or false' }).optional(),
    shm: text(isShm, 'must be a whole number of k, m or g, such as 1g, and at most 4g').optional(),
    megabytes: z.number({ error: 'must be a whole number from 1 to 20000' }).int({ error: 'must be a whole number from 1 to 20000' }).min(1, { error: 'must be a whole number from 1 to 20000' }).max(20000, { error: 'must be a whole number from 1 to 20000' }).optional()
  },
  { error: 'must be an object with an image and its digests' }
)

/** Every key of a manifest but `icon`, which is read apart. */
const fields = {
  id: text(isId, ID_MUST),
  name: text((v) => isLine(v, 40), 'must be 1 to 40 characters on one line'),
  version: text(isVersion, 'must be a semver version, such as 1.0.0'),
  sdk: text(isRange, 'must be a semver range, such as ^1.0.0'),
  description: text((v) => isLine(v, 140), 'must be 1 to 140 characters on one line'),
  items: z.array(item, { error: 'must be a list, which may be empty' }).superRefine((items, ctx) => {
    const twice = repeated(items.map((i) => i.kind))
    if (twice !== undefined) ctx.addIssue({ code: 'custom', message: `has the kind "${twice}" twice` })
  }),
  dependsOn: z.array(text(isId, ID_MUST), { error: 'must be a list of toolkit ids, which may be empty' }).superRefine((ids, ctx) => {
    const twice = repeated(ids)
    if (twice !== undefined) ctx.addIssue({ code: 'custom', message: `names "${twice}" twice` })
  }),
  startsOff: z.boolean({ error: 'must be true or false' }).optional(),
  main: text(isFileInside, FILE_MUST).optional(),
  ui: text(isFileInside, FILE_MUST).optional(),
  views: drawnList,
  panels: drawnList,
  skill: text(isInside, 'must be the relative path of a folder inside the toolkit, with / and no ".."').optional(),
  agents: text(isInside, 'must be the relative path of a folder inside the toolkit, with / and no ".."').optional(),
  container: container.optional()
}

const schema: z.ZodType<ToolkitManifest> = z.object(fields, { error: 'the manifest must be an object' })

/** `['items', 1, 'kind']` as `items[1].kind`. */
const where = (path: PropertyKey[]): string =>
  path.map((key, i) => (typeof key === 'number' ? `[${key}]` : `${i ? '.' : ''}${String(key)}`)).join('')

const ICON_SET_MUST = 'must be an object with a light file'
const ICON_FILE_MUST = 'must be the relative path of a .svg file inside the toolkit, with / and no ".."'

/** One line for each key of `value` that `known` does not have; none where it is no object. `prefix` is its path. */
function unknownKeys(value: unknown, known: readonly string[], prefix: string): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  return Object.keys(value)
    .filter((key) => !known.includes(key))
    .map((key) => `${prefix}${key.split(LINE_BREAKS).join(' ')} is not known to this MOLDA and is left out`)
}

/** The unknown keys of the manifest itself and of each entry of its lists, of a value the schema has taken. */
function unknownInFields(value: Record<string, unknown>): string[] {
  const lists = [['items', item], ['views', drawn], ['panels', drawn]] as const
  return [
    ...unknownKeys(value, [...Object.keys(fields), 'icon'], ''),
    ...unknownKeys(value.container, Object.keys(container.shape), 'container.'),
    ...lists.flatMap(([name, entry]) =>
      ((value[name] ?? []) as unknown[]).flatMap((one, i) => unknownKeys(one, Object.keys(entry.shape), `${name}[${i}].`))
    )
  ]
}

const SET_KEYS = ['light']

/** One set of drawings, or none without a good `light`. What is wrong is said in `warnings`. */
function iconSet(value: unknown, field: string, warnings: string[]): IconFiles | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    warnings.push(`${field} ${ICON_SET_MUST}`)
    return undefined
  }
  const { light } = value as { light?: unknown }
  if (typeof light === 'string' && isFileInside(light) && /\.svg$/i.test(light)) return { light }
  warnings.push(`${field}.light ${ICON_FILE_MUST}`)
  return undefined
}

/** Read apart from the rest of the manifest, which an icon never refuses. */
function readIcon(value: unknown): { icon?: ToolkitIcon; warnings: string[] } {
  if (value === undefined) return { warnings: [] }
  const given = (value as { small?: unknown } | null)?.small
  const warnings = [...unknownKeys(value, [...SET_KEYS, 'small'], 'icon.'), ...unknownKeys(given, SET_KEYS, 'icon.small.')]
  const large = iconSet(value, 'icon', warnings)
  if (!large) return { warnings }
  const small = given === undefined ? undefined : iconSet(given, 'icon.small', warnings)
  return { icon: small ? { ...large, small } : large, warnings }
}

/**
 * Reads the parsed JSON of a `toolkit.json` by the host's own rules, so a toolkit can test its manifest against them.
 * It never throws.
 *
 * A value that is no manifest gives `ok: false` with every problem it has, one line each, starting with the field's
 * name. Otherwise `manifest` has the keys of `ToolkitManifest` and no other, with `views` and `panels` `[]` when left
 * out.
 *
 * `warnings`, which is there only when there is one, holds a line for each thing left out of a manifest that is taken:
 * what is wrong with `icon`, and each key the contract does not have. Such a key is ignored with a warning, never a
 * problem, at the top, in `icon` and `icon.small`, and in each entry of `items`, `views` and `panels`; the line is
 * `<path> is not known to this MOLDA and is left out`, such as for `items[0].colour`. So a manifest may use a key that
 * a later 1.y adds and still load on this one. The words of a problem or of a warning are for a person to read, and
 * may change in any version.
 */
export function parseManifest(value: unknown): { ok: true; manifest: ToolkitManifest; warnings?: string[] } | { ok: false; problems: string[] } {
  const read = schema.safeParse(value)
  const problems = read.success ? [] : read.error.issues.map((i) => (i.path.length ? `${where(i.path)} ${i.message}` : i.message))
  // Looked for in the value itself, so that it is said beside the problems of other fields.
  const { id, dependsOn, items, views, panels } = (value ?? {}) as Partial<Record<keyof ToolkitManifest, unknown>>
  if (typeof id === 'string' && Array.isArray(dependsOn) && dependsOn.includes(id)) problems.push('dependsOn names the toolkit itself')
  problems.push(...unlistedKinds(items, 'views', views), ...unlistedKinds(items, 'panels', panels))
  if (!read.success || problems.length) return { ok: false, problems }
  const { icon, warnings: ofIcon } = readIcon((value as { icon?: unknown }).icon)
  const warnings = [...unknownInFields(value as Record<string, unknown>), ...ofIcon]
  return { ok: true, manifest: icon ? { ...read.data, icon } : read.data, ...(warnings.length ? { warnings } : {}) }
}
