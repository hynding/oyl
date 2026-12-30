/**
 * The text a form shows for a failed submit. Domain constructors speak in field names
 * ("text must be non-empty"); a person reads "Write something first". Known domain
 * messages are reworded; anything else is shown as thrown, starting with a capital.
 */
const REWORDED: readonly [RegExp, string][] = [
  [/^text must be non-empty/, 'Write something first'],
  [/^title must be non-empty/, 'Give it a title'],
  [/^occasion name must be non-empty/, 'Name the occasion'],
  [/^(display)?name must be non-empty/i, 'Give it a name'],
  [/^kind must be non-empty/, 'Pick a kind'],
]

export function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  for (const [pattern, text] of REWORDED) if (pattern.test(message)) return text
  return message.charAt(0).toUpperCase() + message.slice(1)
}
