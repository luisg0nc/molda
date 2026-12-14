// The little of an element that mounting a view needs, for tests, which run with no DOM.

export class FakeElement {
  children: FakeElement[] = []
  className = ''
  readonly style: Record<string, string> = {}
  readonly attributes: Record<string, string> = {}
  parent: FakeElement | null = null
  hidden = false
  /** What a laid-out element measures. */
  clientWidth = 800
  clientHeight = 600
  private own = ''
  readonly ownerDocument = { createElement: (): FakeElement => new FakeElement(), defaultView: { devicePixelRatio: 1 } }

  get textContent(): string {
    return this.own + this.children.map((child) => child.textContent).join('')
  }

  set textContent(words: string) {
    this.children = []
    this.own = words
  }

  replaceChildren(...children: FakeElement[]): void {
    this.own = ''
    this.children = children
  }

  append(...children: FakeElement[]): void {
    for (const child of children) child.parent = this
    this.children.push(...children)
  }

  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this)
    this.parent = null
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value
  }

  /** As the DOM's type, for what is handed one. */
  get asElement(): HTMLElement {
    return this as unknown as HTMLElement
  }
}
