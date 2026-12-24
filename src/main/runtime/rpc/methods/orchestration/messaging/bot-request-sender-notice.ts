export function tellSender(
  _runtime: unknown,
  _db: unknown,
  _message: unknown,
  _outcome: unknown,
  _why: unknown,
  _extra?: unknown,
  beforeWrite?: () => void
): void {
  beforeWrite?.()
}
