// The generic patterns of the audit: what no public repository should hold, whoever owns it. Personal words are not
// here. They come from a file outside every repository (README.md).
//
// Each text pattern begins only where its first run of characters begins (a lookbehind), so that a long run with no
// match, such as base64 in a minified file, is read once and not once from each of its characters.

const OCTET = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)'

// `icon@2x.png` has the shape of an address and is a file's name.
const FILE_ENDINGS = /\.(?:avif|css|gif|html|ico|jpe?g|js|json|md|png|svg|ts|webp)$/i

/** Each is `{ kind, regex, keep? }`: `keep(match, text, end)` answers false for a match that is not one. */
export const TEXT_PATTERNS = [
  { kind: 'home path', regex: /\/(?:home|Users)\/[\p{L}\p{N}._-]+\//gu },
  {
    kind: 'private address',
    regex: new RegExp(
      `(?<![\\d.])(?:10\\.${OCTET}|172\\.(?:1[6-9]|2\\d|3[01])|192\\.168)\\.${OCTET}\\.${OCTET}(?!\\.?\\d)`,
      'g'
    )
  },
  {
    // Not a dotfile such as `.env.local`, not a file such as `settings.local.json`, and not a call.
    kind: 'local hostname',
    regex: /(?<![A-Za-z0-9_.$-])(?:[A-Za-z0-9-]{1,63}\.){1,8}(?:local|lan)(?![A-Za-z0-9_(-]|\.[A-Za-z0-9])/gi
  },
  { kind: 'private key', regex: /-----BEGIN (?:[A-Z0-9]+ ){0,4}PRIVATE KEY(?: BLOCK)?-----/g },
  { kind: 'GitHub token', regex: /(?<![A-Za-z0-9])(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  {
    // A digit is asked for, so that a long name with dashes is not taken for a key.
    kind: 'sk- key',
    regex: /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/g,
    keep: (match) => /\d/.test(match)
  },
  { kind: 'AWS key id', regex: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Za-z])/g },
  { kind: 'Slack token', regex: /(?<![A-Za-z0-9])xox[bp]-[A-Za-z0-9-]{10,}/g }
]

// A top-level domain of two letters is a country's, and these are all there are: IANA's list (tlds-alpha-by-domain) of
// December 2026. Compressed bytes, a video's picture, make the shape of an address by chance, and no mail goes to what
// ends in two other letters.
const COUNTRY_ENDINGS = new Set(
  `ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bv bw by bz ca cc cd
  cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gb gd ge
  gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki
  km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my
  mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se
  sg sh si sj sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz
  va vc ve vg vi vn vu wf ws ye yt za zm zw`.split(/\s+/)
)

const noSuchEnding = (match) => {
  const ending = match.slice(match.lastIndexOf('.') + 1)
  return ending.length === 2 && !COUNTRY_ENDINGS.has(ending.toLowerCase())
}

/** Addresses are held against `--expect`, so they are not one of the patterns above. */
export const EMAIL = {
  kind: 'email',
  regex: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![A-Za-z0-9-])/g,
  // `git@host:owner/repository` is an address of a repository.
  keep: (match, text, end) =>
    !FILE_ENDINGS.test(match) && !noSuchEnding(match) && !(match.startsWith('git@') && text[end] === ':')
}

/**
 * Whether `--expect` names this address. An expected word is a whole address, a domain written `@domain`, or a GitHub
 * login, which expects that login's noreply address and no other.
 */
export function isExpectedEmail(email, expected) {
  const address = email.toLowerCase()
  return expected.some((entry) => {
    const word = entry.toLowerCase()
    if (word.startsWith('@')) return address.endsWith(word)
    if (word.includes('@')) return address === word
    const [local, domain] = address.split('@')
    return domain === 'users.noreply.github.com' && local.replace(/^\d+\+/, '') === word
  })
}

/** Names no commit may ever have held, at any depth: a file's or a folder's. */
export const FORBIDDEN_NAMES = [
  { label: '.env*', regex: /^\.env/i },
  { label: '*.pem', regex: /\.pem$/i },
  { label: '*.key', regex: /\.key$/i },
  { label: 'credentials*', regex: /^credentials/i }
]

/** What a person has to look at, since a search of text cannot read it. */
export const IMAGE_NAME = /\.(?:avif|bmp|gif|heic|icns|ico|jpe?g|mov|mp4|pdf|png|psd|svg|tiff?|webm|webp|xcf)$/i

const SIGNATURES = [
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], // PNG
  [0xff, 0xd8, 0xff], // JPEG
  [0x47, 0x49, 0x46, 0x38] // GIF
]

/** A picture whose name does not say so. */
export const looksLikeImage = (bytes) =>
  SIGNATURES.some((signature) => signature.every((byte, index) => bytes[index] === byte))

export const LARGE_BLOB_BYTES = 1024 * 1024
