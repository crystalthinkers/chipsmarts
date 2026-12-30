import { Component, type ReactNode } from 'react'

/** Keeps the rest of the site working when one page fails. */
export class Safety extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? (
      <section className="band">
        <h1>Something went wrong here</h1>
        <p className="mt-3 text-lg text-soft">Your wallet and saved strategies are safe. Reload the page to carry on.</p>
        <button className="go mt-5" onClick={() => location.reload()}>Reload</button>
      </section>
    ) : this.props.children
  }
}
