// A toolkit for the tests that depends on the example: its tool counts words with what the example publishes.
export function activate(host) {
  const example = host.use('example')
  if (!example) throw new Error('the example publishes nothing')
  host.tools.register({
    name: 'count',
    description: 'Counts the words of a sentence of its own, with what the example toolkit publishes.',
    input: {},
    run: () => ({ text: `${example.wordCount('one two  three\n')} words` })
  })
}
