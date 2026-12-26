import fs from 'node:fs'
import { newSession } from '../sessions/store.js'
import { AcpChat, type AcpSignIn, type AcpView } from './chat.js'
import type { ModelPricing } from '../types.js'
import type { AcpProgram } from './programs.js'

// The plan behind a program (acp/programs.ts), as Settings and the model picker see it: connected
// or not, and the models it has. Asking opens an empty chat in the program and closes it again.

export interface PlanModel {
  id: string
  name: string
  description?: string
  /** What its maker's API charges for it, filled in for the picker (providers/prices.ts). */
  apiPricing?: ModelPricing
}

export interface PlanView {
  /** `new`: never connected here. `off`: it was signed out. */
  state: 'new' | 'checking' | 'connected' | 'signIn' | 'signingIn' | 'off' | 'failed'
  error?: string
  models: PlanModel[]
  signIns: AcpSignIn[]
  canSignOut: boolean
}

interface Saved {
  connected: boolean
  models: PlanModel[]
  canSignOut: boolean
}

export class AcpPlan {
  private saved: Saved = { connected: false, models: [], canSignOut: false }
  private chat: AcpChat | null = null
  private error?: string
  /** Signed out here, so it isn't connected again by itself. */
  private out = false

  constructor(
    readonly program: AcpProgram,
    private readonly o: { file: string; cwd: string; find: () => string | null; version: string; onChange: () => void },
  ) {
    try {
      const raw = JSON.parse(fs.readFileSync(o.file, 'utf8')) as Partial<Saved>
      if (Array.isArray(raw.models)) this.saved = { connected: !!raw.connected, models: raw.models.filter((m) => typeof m?.id === 'string' && typeof m?.name === 'string'), canSignOut: !!raw.canSignOut }
    } catch {
      /* not connected yet */
    }
  }

  get connected(): boolean {
    return this.saved.connected
  }

  view(): PlanView {
    const now = this.chat?.view()
    const { models, canSignOut, connected } = this.saved
    const state: PlanView['state'] = now?.state === 'signIn' || now?.state === 'signingIn' ? now.state : now ? (connected ? 'connected' : 'checking') : this.error ? 'failed' : connected ? 'connected' : this.out ? 'off' : 'new'
    return { state, ...(this.error && { error: this.error }), models, signIns: now?.signIns ?? [], canSignOut }
  }

  /** Any chat on the program tells what it learned: its models, or that it's signed out. */
  learn(v: Pick<AcpView, 'state' | 'options' | 'canSignOut'>): void {
    const model = v.options.find((o) => o.category === 'model')
    if (v.state === 'ready') {
      this.error = undefined
      const models = model ? model.choices.map((c) => ({ id: c.value, name: c.name, ...(c.description && { description: c.description }) })) : this.saved.models
      this.keep({ connected: true, models: models.length ? models : [{ id: '', name: this.program.name }], canSignOut: v.canSignOut })
    } else if (v.state === 'signIn') this.keep({ ...this.saved, connected: false })
  }

  private keep(next: Saved) {
    if (JSON.stringify(next) === JSON.stringify(this.saved)) return
    this.saved = next
    try {
      fs.writeFileSync(this.o.file, JSON.stringify(next, null, 1))
    } catch {
      /* asked again next time */
    }
    this.o.onChange()
  }

  /** Looks whether it's signed in, and at its models. Leaves the sign-in open when it needs one. */
  async check(): Promise<void> {
    if (this.chat) return
    this.error = undefined
    this.out = false
    const chat = (this.chat = this.open())
    this.o.onChange()
    await chat.start()
    this.settle(chat)
  }

  async signIn(methodId: string): Promise<void> {
    const chat = this.chat
    if (!chat) return
    await chat.signIn(methodId)
    this.settle(chat)
  }

  async signOut(): Promise<void> {
    const chat = this.chat ?? this.open()
    this.chat = chat
    try {
      await chat.signOut()
      this.keep({ ...this.saved, connected: false })
      this.out = true
    } catch (e) {
      this.error = (e as Error).message
    }
    this.close()
  }

  /** Leaves an open sign-in. */
  cancel(): void {
    this.close()
  }

  private open(): AcpChat {
    const chat: AcpChat = new AcpChat({
      session: newSession(this.o.cwd, { providerId: this.program.id, modelId: '' }),
      program: this.program,
      find: this.o.find,
      version: this.o.version,
      onEvent: () => {},
      onSave: () => {},
      onView: () => {
        if (this.chat === chat) this.learn(chat.view())
        this.o.onChange()
      },
      askPermission: async () => ({ type: 'deny' }),
    })
    return chat
  }

  private settle(chat: AcpChat) {
    const v = chat.view()
    if (this.chat !== chat || v.state === 'signIn' || v.state === 'signingIn') return
    if (v.state === 'failed') this.error = v.error || 'It did not start.'
    this.close()
  }

  private close() {
    const chat = this.chat
    this.chat = null
    chat?.dispose()
    this.o.onChange()
  }

  dispose(): void {
    this.chat?.dispose()
    this.chat = null
  }
}
