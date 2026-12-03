import { describe, expect, test } from 'vitest'
import { isGlb, isPng, pictureType } from './preview'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(20).fill(0)]
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

describe('what a picture is, told by its first bytes', () => {
  test('a PNG by its signature, whatever the file is called', () => {
    expect(pictureType(new Uint8Array(PNG))).toBe('image/png')
    expect(isPng(new Uint8Array(PNG.slice(0, 10)))).toBe(false)
  })

  test('an SVG by its first words, after a mark and blanks', () => {
    expect(pictureType(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml')
    expect(pictureType(bytes('﻿ \n<?xml version="1.0"?><svg/>'))).toBe('image/svg+xml')
  })

  test('nothing else: a script, HTML, a binary glTF', () => {
    for (const other of ['<script>alert(1)</script>', '<html><svg/></html>', 'glTF....', '']) expect(pictureType(bytes(other))).toBeNull()
  })

  test('a binary glTF by its magic', () => {
    expect(isGlb(bytes('glTF\u0002\0\0\0\u0010\0\0\0'))).toBe(true)
    expect(isGlb(bytes('GLTF\u0002\0\0\0\u0010\0\0\0'))).toBe(false)
  })
})
