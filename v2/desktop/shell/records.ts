export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(record) : []
}
