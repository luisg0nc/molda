// Each chapter's labels on the model: two words each, the point of the model it names, in millimetres, and the part
// that point is on, which is a group of the model and moves with it.

const newtons = (n) => `${Math.abs(n).toFixed(3)} N`

/** The labels of every view, from what `demo/made-car.json` says. */
export function tagsOf({ model, checks, flow, strength }) {
  const { anchors } = model
  const tag = (name, note, anchor, group, dot) => ({ name, note, anchor, group, ...(dot && { dot }) })
  const fit = checks.find((check) => check.id === model.linkCheck)
  const body = flow.items.body.downforceN
  return {
    whole: [tag('body', 'torno', anchors.roof, 'shell'), tag('wing', 'torno', anchors.wing, 'wing')],
    torno: [tag('shell', 'body', anchors.roof, 'shell'), tag('floor', 'body', anchors.floor, 'floor'), tag('wing', 'torno', anchors.wing, 'wing')],
    pino: [tag('U1', 'ESP32-C3', anchors.module, 'parts'), tag('U3', '3.3 V regulator', anchors.regulator, 'parts'), tag('J2', 'motor', anchors.motor, 'parts')],
    link: [tag('board', 'sits in body', anchors.module, 'parts'), tag(fit.verdict.replace('Passing, ', ''), 'passing', anchors.rim, 'floor', 'ok')],
    tunel: [
      tag('wing', `${newtons(flow.items.wing.downforceN)} down`, anchors.wingSkin, 'pressure'),
      tag('body', `${newtons(body)} ${body < 0 ? 'up' : 'down'}`, anchors.roofSkin, 'pressure')
    ],
    limite: [tag('held here', 'bolted to the deck', anchors.foot, 'stress'), tag('lifted here', `${strength.forceN[2]} N, up`, anchors.lifted, 'stress')],
    done: []
  }
}
