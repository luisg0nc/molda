import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { drive, find } from '../../../test/drive'
import { ToolkitLogo } from '../ToolkitLogo'
import { ItemPicture } from './ItemPicture'

const props = { projectId: 'p1', item: 'box', version: '3', owner: { name: 'Example' } }

describe("an item's picture", () => {
  test('is the one kept with the project, and says nothing of its own, beside the id', () => {
    // A server render says beforehand which pictures to fetch, which the window's own never does.
    expect(renderToStaticMarkup(<ItemPicture {...props} />).replace(/<link rel="preload"[^>]*\/>/g, '')).toBe('<div class="map-pic"><img alt="" src="molda-project://p1/pictures/box.png?v=3" draggable="false"/></div>')
  })

  test('is the card picture of the build when there is one, before the kept picture', () => {
    const html = renderToStaticMarkup(<ItemPicture {...props} card="kit/builds/box/2/pics/card one.svg" />).replace(/<link rel="preload"[^>]*\/>/g, '')
    expect(html).toBe('<div class="map-pic"><img alt="" src="molda-project://p1/kit/builds/box/2/pics/card%20one.svg" draggable="false"/></div>')
  })

  test('is the card picture even where no kept picture is told of', () => {
    expect(renderToStaticMarkup(<ItemPicture {...props} version={undefined} card="kit/builds/box/2/card.png" />)).toContain('src="molda-project://p1/kit/builds/box/2/card.png"')
  })

  test('is the kept picture when the card picture does not come, and then the logo', () => {
    drive(ItemPicture, { ...props, card: 'kit/builds/box/2/card.svg' }, [
      (tree) => find(tree, (one) => one.type === 'img').props.onError(),
      (tree) => expect(find(tree, (one) => one.type === 'img').props.src).toBe('molda-project://p1/pictures/box.png?v=3'),
      (tree) => find(tree, (one) => one.type === 'img').props.onError(),
      (tree) => expect(find(tree, (one) => one.type === ToolkitLogo).props).toMatchObject({ name: 'Example', size: 32 })
    ])
  })

  test('is not asked for while main has told of none: its toolkit’s logo is there', () => {
    const html = renderToStaticMarkup(<ItemPicture {...props} version={undefined} />)
    expect(html).not.toContain('pictures/')
    expect(html).toContain('toolkit-logo')
  })

  test('is its toolkit’s logo when the one told of does not come', () => {
    const html = drive(ItemPicture, props, [(tree) => find(tree, (one) => one.type === 'img').props.onError()])
    expect(html).not.toContain('<img alt=""')
    expect(html).toContain('toolkit-logo')
    drive(ItemPicture, props, [
      (tree) => find(tree, (one) => one.type === 'img').props.onError(),
      (tree) => expect(find(tree, (one) => one.type === ToolkitLogo).props).toMatchObject({ name: 'Example', size: 32 })
    ])
  })
})
