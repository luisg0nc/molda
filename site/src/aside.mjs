// What a page says where it has nothing of a toolkit to show. The site is built without one only under an exactly empty
// toolkits.lock.json (`astro.config.mjs`), and then that toolkit's chapter stands aside. Read at build alone.
import { EMPTY_LOCK } from '../../scripts/lock-words.mjs'

export const notHere = (id) => `toolkits/${id} is not here, and ${EMPTY_LOCK}.`
