export async function routeBotMail(
  _ctx: unknown,
  input: { to: string; body?: string; [key: string]: unknown }
): Promise<{ to: string; body?: string } | { receipt: unknown }> {
  return { to: input.to, ...(input.body !== undefined ? { body: input.body } : {}) }
}
