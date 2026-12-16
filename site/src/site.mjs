// What the site says in more than one place, and its one setting.

/** Whether the animated mascot stands in place of the word "Claude" in each toolkit's line. Off, the word stands. */
export const MASCOT = true

/** The release the install page names. Its files are what CI's Package job and the Mac's workflow make. */
export const VERSION = '1.5.0'

export const REPOSITORY = 'https://github.com/luisg0nc/molda'
export const RELEASES = `${REPOSITORY}/releases/latest`

/** The toolkits that come with MOLDA, in the order the site shows them, each with its line. `{claude}` is the mascot. */
export const TOOLKITS = [
  { id: 'torno', line: 'torno gives {claude} the tools to model parts.' },
  { id: 'pino', line: 'pino gives {claude} the tools to design circuit boards.' },
  { id: 'limite', line: 'limite lets {claude} check whether a part is strong enough.' },
  { id: 'tunel', line: 'tunel lets {claude} see how air flows round a part.' },
  { id: 'guia', line: 'guia lets {claude} write a booklet: what you need, and how to put it together.' }
]

const chapter = (id) => ({ url: `/${id}/`, words: `The ${id} chapter` })
// Each of them has a repository of its own, under the account that has MOLDA's.
const ownRepository = (id) => ({ url: REPOSITORY.replace(/molda$/, id), words: `The ${id} repository` })

/** What the Toolkits page says of each toolkit that its manifest does not. */
export const TOOLKITS_PAGE = [
  {
    id: 'torno',
    needs: 'Nothing to install. uv, which runs its engine, comes with MOLDA. The first setup downloads about 900 MB.',
    manual: chapter('torno'),
    repository: ownRepository('torno')
  },
  {
    id: 'pino',
    needs: 'KiCad 10, with kicad-cli and its symbol and footprint libraries. You install it. For routing, you also install the router, from inside MOLDA.',
    manual: chapter('pino'),
    repository: ownRepository('pino')
  },
  {
    id: 'limite',
    needs: 'CalculiX 2.20 or later, which you install. gmsh comes with the setup, and on Linux needs a few system libraries, libGLU.so.1 among them. limite also needs torno switched on.',
    manual: chapter('limite'),
    repository: ownRepository('limite')
  },
  {
    id: 'tunel',
    needs: 'OpenFOAM from ESI (openfoam.com), version v2406 or newer, which you install. gmsh comes with the setup, and on Linux needs a few system libraries, libGLU.so.1 among them. tunel also needs torno switched on.',
    manual: chapter('tunel'),
    repository: ownRepository('tunel')
  },
  {
    id: 'guia',
    needs: 'Nothing to install: guia has no engine. Until 1.0 it starts switched off in a new project, and you switch it on in the list of the project\'s toolkits.',
    manual: chapter('guia'),
    repository: ownRepository('guia')
  }
]

/** The manual in reading order: the three pages of the quickstart, then the chapters. */
export const QUICKSTART = [
  { url: '/install/', name: 'Install' },
  { url: '/first-run/', name: 'First run' },
  { url: '/part-and-board/', name: 'From nothing to a part and a board' }
]
export const CHAPTERS = [
  { url: '/torno/', name: 'torno' },
  { url: '/pino/', name: 'pino' },
  { url: '/limite/', name: 'limite' },
  { url: '/tunel/', name: 'tunel' },
  { url: '/guia/', name: 'guia' },
  { url: '/write-a-toolkit/', name: 'Write a toolkit' }
]
