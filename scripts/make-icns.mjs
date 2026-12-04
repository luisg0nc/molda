#!/usr/bin/env node
// Makes the Mac's icon, `host/build/icon.icns`, from the icon's source, `host/src/assets/molda.svg`, drawn at each size
// by `rsvg-convert`. Run it by hand after a change to the source, on a computer that has rsvg-convert; what it writes is
// kept in git, so making the package needs neither. An icns is the word `icns`, the file's length, and one entry for
// each size: its type, its length and a PNG.

import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Each entry's type and the side of its PNG in pixels. `ic10` to `ic14` are the sizes of a screen of twice the dots. */
const ENTRIES = [
  ['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
  ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]
]

const source = fileURLToPath(new URL('../host/src/assets/molda.svg', import.meta.url))
const drawn = (side) => execFileSync('rsvg-convert', ['-w', String(side), '-h', String(side), source], { maxBuffer: 64 * 1024 * 1024 })

/** A type or the file's word, then a length that counts these eight bytes too, then what is in it. */
function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.write(type, 'latin1')
  head.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([head, data])
}

const out = fileURLToPath(new URL('../host/build/icon.icns', import.meta.url))
writeFileSync(out, chunk('icns', Buffer.concat(ENTRIES.map(([type, side]) => chunk(type, drawn(side))))))
console.log(`wrote ${out}`)
