/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/**
 * Runs inside the page: marks the part under the pointer, and resolves with the one that is clicked
 * (null on Esc). It stands on its own, as only its text gets there.
 */
export function pickInPage(): Promise<unknown> {
  type Any = any
  const w = window as Any
  w.__ninoPick?.(null)
  return new Promise((resolve) => {
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;border:0;margin:0;padding:0;background:none;display:block'
    const root = host.attachShadow({ mode: 'closed' })
    root.innerHTML =
      '<style>i{position:fixed;box-sizing:border-box;border:2px solid #fff;outline:2px solid #000;border-radius:4px;background:rgba(127,127,127,.22);transition:all .07s linear;display:none}b{position:fixed;font:600 12px/1 system-ui,sans-serif;color:#fff;background:#000;border:1px solid #fff;border-radius:6px;padding:5px 7px;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;display:none}</style><i></i><b></b>'
    const mark = root.querySelector('i') as HTMLElement
    const tag = root.querySelector('b') as HTMLElement
    const cursor = document.createElement('style')
    cursor.textContent = '*{cursor:crosshair!important}'
    document.documentElement.append(host, cursor)
    let on: Element | null = null
    const says = (el: Element) => ((el as HTMLInputElement).placeholder || el.getAttribute('aria-label') || el.getAttribute('alt') || (el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
    const label = (el: Element) => {
      const text = says(el).slice(0, 40)
      return el.tagName.toLowerCase() + (text ? ` “${text}”` : el.id ? ` #${el.id}` : '')
    }
    const at = (e: MouseEvent) => {
      let el = document.elementFromPoint(e.clientX, e.clientY)
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(e.clientX, e.clientY)
        if (!inner || inner === el) break
        el = inner
      }
      // The bits of an icon are one thing.
      return el?.closest('svg') ?? el
    }
    const show = (el: Element | null) => {
      on = el
      mark.style.display = tag.style.display = el ? 'block' : 'none'
      if (!el) return
      const r = el.getBoundingClientRect()
      Object.assign(mark.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
      tag.textContent = label(el)
      Object.assign(tag.style, { left: `${Math.max(4, Math.min(r.left, innerWidth - 150))}px`, top: `${r.top > 30 ? r.top - 28 : Math.min(r.bottom + 5, innerHeight - 28)}px` })
    }
    const selector = (el: Element) => {
      const parts: string[] = []
      for (let x: Element | null = el; x && x !== document.documentElement && parts.length < 7; x = x.parentElement) {
        if (x.id) {
          parts.unshift(`#${CSS.escape(x.id)}`)
          break
        }
        const name = x.tagName.toLowerCase()
        const classes = [...x.classList].slice(0, 3).map((c) => `.${CSS.escape(c)}`).join('')
        const same = x.parentElement ? [...x.parentElement.children].filter((y) => y.tagName === x!.tagName) : []
        parts.unshift(name + classes + (same.length > 1 ? `:nth-of-type(${same.indexOf(x) + 1})` : ''))
      }
      return parts.join(' > ')
    }
    // React, Vue and Svelte leave a trail while a site is being built.
    const made = (el: Element) => {
      const names: string[] = []
      let source = ''
      const name = (t: Any): string => (typeof t === 'function' ? t.displayName || t.name : t && typeof t === 'object' ? t.displayName || name(t.type || t.render) : '') || ''
      try {
        for (let x: Any = el; x && !names.length; x = x.parentElement) {
          const key = Object.keys(x).find((k) => k.startsWith('__reactFiber$'))
          if (!source && x.__svelte_meta?.loc) source = `${x.__svelte_meta.loc.file}:${x.__svelte_meta.loc.line}`
          for (let f = key && x[key]; f && names.length < 5; f = f.return) {
            const n = typeof f.type === 'string' ? '' : name(f.type)
            if (n && n !== names[0]) names.unshift(n)
            if (!source && f._debugSource) source = `${f._debugSource.fileName}:${f._debugSource.lineNumber}`
          }
          for (let v = x.__vueParentComponent; v && names.length < 5; v = v.parent) {
            const n = v.type?.name || v.type?.__name
            if (n) names.unshift(n)
            if (!source && v.type?.__file) source = v.type.__file
          }
        }
      } catch {
        /* Only a hint. */
      }
      return { component: names.join(' > '), source }
    }
    const styles = (el: Element) => {
      const s = getComputedStyle(el) as Any
      return ['color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'line-height', 'text-align', 'padding', 'margin', 'border', 'border-radius', 'box-shadow', 'display', 'gap', 'position', 'opacity']
        .map((k) => [k, s.getPropertyValue(k)])
        .filter(([, v]) => v && !['none', 'normal', '0px', 'auto', 'static', '1', 'rgba(0, 0, 0, 0)', 'start'].includes(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ')
    }
    const html = (el: Element) => {
      const copy = el.cloneNode(true) as Element
      copy.querySelectorAll('script,style').forEach((x) => x.remove())
      return copy.outerHTML.length > 2000 ? (copy.cloneNode(false) as Element).outerHTML.replace(/<\/[^>]*>$/, '') + '…' : copy.outerHTML
    }
    const end = (got: unknown) => {
      for (const t of ['mousemove', 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'dblclick', 'contextmenu', 'keydown', 'mouseleave']) removeEventListener(t, hear as Any, true)
      host.remove()
      cursor.remove()
      delete w.__ninoPick
      // Two frames, so it's gone from the picture.
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(got)))
      setTimeout(() => resolve(got), 300)
    }
    const hear = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.type === 'keydown') return end(null)
      if (e.type === 'mouseleave') return e.target === document ? show(null) : undefined
      if (e.type === 'mousemove') return show(at(e as MouseEvent))
      if (e.type !== 'click') return
      const m = e as MouseEvent
      const el = at(m) ?? on
      if (!el) return
      const r = el.getBoundingClientRect()
      const drawn = /^(canvas|img|svg|video)$/i.test(el.tagName)
      end({
        url: location.href,
        label: label(el),
        selector: selector(el),
        html: html(el),
        styles: styles(el),
        ...made(el),
        rect: { x: r.left, y: r.top, width: r.width, height: r.height },
        ...(drawn && { point: { x: m.clientX - r.left, y: m.clientY - r.top } }),
        view: { width: innerWidth, height: innerHeight },
      })
    }
    for (const t of ['mousemove', 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'dblclick', 'contextmenu', 'keydown', 'mouseleave']) addEventListener(t, hear as Any, { capture: true, passive: false } as Any)
    w.__ninoPick = end
  })
}
