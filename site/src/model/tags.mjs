// Each chapter's labels on the model: two words each, the point of the model it names, in millimetres, and the part
// that point is on, which is a group of the model and moves with it.

const newtons = (n) => `${Math.abs(n).toFixed(3)} N`

/** The labels of every view, from what `demo/made-car.json` says. */
export function tagsOf({ model, checks, flow, strength }) {
  const { anchors } = model
  const tag = (name, note, anchor, group, dot) => ({ name, note, anchor, group, ...(dot && { dot }) })
  const said = (id) => checks.find((check) => check.id === id)
  const mast = said('E5')
  const body = flow.items.body.downforceN
  return {
    whole: [tag('body', 'torno', anchors.roof, 'shell'), tag('wing', 'torno', anchors.wing, 'wing'), tag('antenna', 'to the radio', anchors.antenna, 'mast')],
    torno: [tag('shell', 'lifted off', anchors.roof, 'shell'), tag('battery', '2S LiPo', anchors.battery, 'bought'), tag('motor', '370 can', anchors.motor, 'bought'), tag('servo', 'steering', anchors.servo, 'bought')],
    pino: [tag('controller', 'ESP32-C3', anchors.module, 'parts'), tag('radio', 'U.FL socket', anchors.receiver, 'radio'), tag('lights', 'two white LEDs', anchors.led, 'lights')],
    link: [
      tag('mast', `lines up, ${mast.verdict.replace('Passing, ', '')}`, anchors.antenna, 'mast', mast.state === 'passing' ? 'ok' : 'fail')
    ],
    tunel: [
      tag('wing', `${newtons(flow.items.wing.downforceN)} down`, anchors.wingSkin, 'pressure'),
      tag('body', `${newtons(body)} ${body < 0 ? 'up' : 'down'}`, anchors.roofSkin, 'pressure'),
      tag('wheels', `${newtons(flow.items.wheels.dragN)} drag`, anchors.tyreSkin, 'pressure')
    ],
    limite: [tag('held here', 'bolted to the shell', anchors.foot, 'stress'), tag('lifted here', `${strength.forceN[2]} N, up`, anchors.lifted, 'stress')],
    done: []
  }
}
