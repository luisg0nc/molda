// The words of a shelf entry's line as the paragraphs and lists they are. Text only: no markup is read.

export type Block = { kind: 'p'; text: string } | { kind: 'list'; items: string[] }

const ITEM = '- '

/** Paragraphs are told at blank lines. In one, lines that begin with "- " are a list, and the lines before them a paragraph. */
export function proseOf(text: string): Block[] {
  const blocks: Block[] = []
  for (const paragraph of text.split(/\n\s*\n/)) {
    let said: string[] = []
    let items: string[] = []
    const endSaid = (): void => {
      const joined = said.join('\n').trim()
      if (joined !== '') blocks.push({ kind: 'p', text: joined })
      said = []
    }
    const endItems = (): void => {
      if (items.length > 0) blocks.push({ kind: 'list', items })
      items = []
    }
    for (const line of paragraph.split('\n')) {
      if (line.startsWith(ITEM)) {
        endSaid()
        items.push(line.slice(ITEM.length).trim())
      } else {
        endItems()
        said.push(line)
      }
    }
    endSaid()
    endItems()
  }
  return blocks
}

const count = (n: number, one: string, many: string): string => (n === 1 ? one : `${n} ${many}`)

/** How much there is behind "Read all": "1,532 characters, 6 paragraphs and a list". */
export function proseSize(text: string, blocks: Block[]): string {
  const paragraphs = blocks.filter((block) => block.kind === 'p').length
  const lists = blocks.filter((block) => block.kind === 'list').length
  let said = `${text.length.toLocaleString('en')} characters`
  if (paragraphs > 0) said += `, ${count(paragraphs, '1 paragraph', 'paragraphs')}`
  if (lists > 0) said += ` and ${count(lists, 'a list', 'lists')}`
  return said
}
