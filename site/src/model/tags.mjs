// Each chapter's labels on the model: two words each, the point of the model it names, in millimetres, and the part
// that point is on, which is a group of the model and moves with it.

/** The labels of every view, from what `demo/made.json` says. */
export function tagsOf({ anchors, link, study }) {
  const tag = (name, note, anchor, group, dot) => ({ name, note, anchor, group, ...(dot && { dot }) })
  // The tub's back rim near the words' side: from its far corner the link's long label has no room beside the box, and
  // its leader would run the box's whole width.
  const rim = [-22, anchors.tub[1] + 1.3, anchors.tub[2]]
  return {
    whole: [tag('box', 'torno', anchors.box, 'lid'), tag('buttons', 'pino', anchors.button, 'parts'), tag('arm', 'torno', anchors.arm, 'arm')],
    torno: [tag('lid', 'box', anchors.box, 'lid'), tag('tub', 'box', anchors.tub, 'case'), tag('arm', 'torno', anchors.arm, 'arm')],
    pino: [tag('SW2', 'button', anchors.button, 'parts'), tag('U1', 'module', anchors.module, 'parts'), tag('J1', 'USB-C', anchors.usb, 'parts')],
    link: [tag('buttons', 'sits in box', anchors.module, 'parts'), tag(link.verdict.replace('Passing, ', ''), 'passing', rim, 'case', 'ok')],
    limite: [tag('held here', 'at the desk', anchors.held, 'stress'), tag('pushed here', `${study.forceN} N, down`, anchors.pushed, 'stress')],
    done: []
  }
}
