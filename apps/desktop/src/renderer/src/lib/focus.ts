/** You are in the middle of writing something, so nothing may take the keyboard away. */
export function writing(): boolean {
  const el = document.activeElement
  return (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|email|url|)$/.test(el.type))) && !!el.value
}

/** Puts the keyboard on `el` without scrolling, unless you are writing: Enter would then answer what you haven't read. */
export function focusQuietly(el: HTMLElement | null) {
  if (!writing()) el?.focus({ preventScroll: true })
}
