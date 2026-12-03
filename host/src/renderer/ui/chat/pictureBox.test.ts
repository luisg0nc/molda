import { describe, expect, it } from 'vitest'
import { PICTURE_WORDS } from '../../../shared/chatPicture'
import { pictureBoxes } from './pictureBox'
import { type Decoder, takePictures } from './pictureIntake'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const png = (name: string): File => new File([Uint8Array.from([...PNG, 1, 1, 1, 1, 1, 1, 1, 1])], name)

/** Boxes whose decoder answers a picture's size only once `go` is called: an intake is under way until then. */
function slow() {
  let go!: () => void
  const open = new Promise<void>((done) => (go = done))
  const decoder: Decoder = { size: async () => (await open, { width: 3, height: 3 }), scale: async () => null }
  const boxes = pictureBoxes((files, held) => takePictures(files, held, decoder))
  return { boxes, go }
}

describe('the pictures of a box', () => {
  it('says one is being taken from the moment it is handed over until it is in the box', async () => {
    const { boxes, go } = slow()
    const done = boxes.add('s', [png('a.png')])
    expect(boxes.of('s')).toMatchObject({ taking: 1, pictures: [] })
    go()
    await done
    expect(boxes.of('s')).toMatchObject({ taking: 0, pictures: [{ name: 'a.png' }] })
    expect(boxes.of('other')).toMatchObject({ taking: 0, pictures: [] })
  })

  it('holds 8 at most over pastes that come while one is still being taken, and says so once', async () => {
    const { boxes, go } = slow()
    const five = (from: string): File[] => Array.from({ length: 5 }, (_, i) => png(`${from}${i}.png`))
    const both = [boxes.add('s', five('a')), boxes.add('s', five('b'))]
    expect(boxes.of('s').taking).toBe(2)
    go()
    await Promise.all(both)
    expect(boxes.of('s').pictures.map((one) => one.name)).toEqual(['a0.png', 'a1.png', 'a2.png', 'a3.png', 'a4.png', 'b0.png', 'b1.png', 'b2.png'])
    expect(boxes.of('s').news).toEqual({ words: PICTURE_WORDS.tooMany })
  })

  it('keeps what was refused until it is heard, though a later intake went well', async () => {
    const { boxes, go } = slow()
    const both = [boxes.add('s', [new File(['<svg/>'], 'logo.svg')]), boxes.add('s', [png('a.png')])]
    go()
    await Promise.all(both)
    expect(boxes.of('s').news).toEqual({ words: PICTURE_WORDS.notPicture('logo.svg') })
    boxes.heard('s')
    expect(boxes.of('s').news).toBeNull()
    await boxes.add('s', [png('b.png')])
    expect(boxes.of('s').news).toEqual({ words: null })
  })

  it('says why when the intake fails, and is not left taking', async () => {
    const boxes = pictureBoxes(async () => Promise.reject(new Error('The file could not be read.')))
    await boxes.add('s', [png('a.png')])
    expect(boxes.of('s')).toMatchObject({ taking: 0, news: { words: 'The file could not be read.' } })
  })

  it('takes nothing from an empty hand', async () => {
    const boxes = pictureBoxes()
    await boxes.add('s', [])
    expect(boxes.of('s')).toMatchObject({ taking: 0, news: null })
  })
})
