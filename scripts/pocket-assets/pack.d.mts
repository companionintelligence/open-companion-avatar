// The two app workspaces use different major versions of Vite.
export function pocketPack(): {
  name: string
  apply?: 'build'
  enforce?: 'pre'
  resolveId?(source: string, importer?: string): string | null
  config?(): { define: Record<string, string> }
  configResolved?(config: { root: string; build: { ssr?: unknown; outDir: string } }): void
  writeBundle?(): Promise<void>
}
