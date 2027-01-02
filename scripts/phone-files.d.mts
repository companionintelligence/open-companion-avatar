export const origin: string
export const groups: Record<string, { label: string; together?: boolean; recurring?: boolean }>
export const keptAvatars: string[]
export function downloadGroup(path: string): string | undefined
