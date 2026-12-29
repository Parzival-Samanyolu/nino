import type { ChatMessage, ImageAttachment } from '@harness/core'
import type { ShownImage } from '../shared/ipc'

/** Makes a small copy of a picture, or null when it can't (then the picture itself is shown). */
export type Shrink = (data: Buffer) => { data: Buffer; mediaType: string } | null

/**
 * Small previews of the pictures in a chat. The window gets an address for each instead of the
 * picture itself: a photo is megabytes, and every change in the app sends the open chat again.
 */
export class Previews {
  private n = 0
  /** Held weakly: a preview goes with its chat. */
  private urls = new WeakMap<ImageAttachment, string>()
  private made = new WeakMap<ImageAttachment, { data: Buffer; mediaType: string }>()
  private byId = new Map<string, WeakRef<ImageAttachment>>()

  constructor(private readonly shrink: Shrink) {}

  private url(image: ImageAttachment): string {
    let url = this.urls.get(image)
    if (!url) {
      for (const [id, ref] of this.byId) if (!ref.deref()) this.byId.delete(id)
      const id = String(++this.n)
      this.byId.set(id, new WeakRef(image))
      this.urls.set(image, (url = `nino-media://preview/${id}`))
    }
    return url
  }

  /** A message as the window needs it: pictures as previews, and none of those only the model looks at. */
  light(m: ChatMessage): ChatMessage {
    if (m.role === 'user' && m.images?.length) return { ...m, images: m.images.map((i): ShownImage => ({ name: i.name, mediaType: i.mediaType, data: '', preview: this.url(i) })) }
    if (m.role === 'tool' && m.images?.length) {
      const { images: _, ...rest } = m
      return rest
    }
    return m
  }

  get(id: string): { data: Buffer; mediaType: string } | null {
    const image = this.byId.get(id)?.deref()
    if (!image) return null
    let got = this.made.get(image)
    if (!got) {
      const data = Buffer.from(image.data, 'base64')
      const small = this.shrink(data)
      got = small ?? { data, mediaType: image.mediaType }
      // The picture itself is already in memory once; only small copies are worth keeping.
      if (small) this.made.set(image, small)
    }
    return got
  }
}
