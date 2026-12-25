declare module 'plotly.js-gl3d-dist-min' {
  interface PlotlyApi {
    react(el: HTMLElement, data: object[], layout: object, config?: object): Promise<unknown>
    restyle(el: HTMLElement, update: object, traces: number[]): Promise<unknown>
    relayout(el: HTMLElement, update: object): Promise<unknown>
    purge(el: HTMLElement): void
    Plots: { resize(el: HTMLElement): void }
  }
  const Plotly: PlotlyApi
  export default Plotly
}
