import { Component, type ReactNode } from 'react'

interface Props { resetKey: string; children: ReactNode }

/** Menahan error render di satu panel supaya BIN yang sedang diedit tetap bisa diekspor. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="p-4">
        <p className="font-semibold text-bad">Panel ini gagal ditampilkan</p>
        <p className="num mt-1 text-dim">{this.state.error.message}</p>
        <p className="mt-2 text-dim">Data BIN tidak hilang. Pilih tab atau parameter lain, atau ekspor BIN dari toolbar.</p>
        <button className="btn mt-3" onClick={() => this.setState({ error: null })}>Coba lagi</button>
      </div>
    )
  }
}
