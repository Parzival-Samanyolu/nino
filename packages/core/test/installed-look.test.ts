import { beforeAll, describe, expect, it } from 'vitest'

// The desktop app's own code, outside this package's type check.
interface Files {
  APP_ID: string
  macRename(bundle: string, name: string, home: string): string | null
  icoFrom(images: { size: number; png?: Buffer; pixels?: Buffer }[]): Buffer
  installerKey(appId: string): string
  ownLauncher(text: string): boolean
  launcherFor(installed: string, name: string, icon: string): string
}
let look: Files
beforeAll(async () => {
  look = (await import(new URL('../../../apps/desktop/src/main/installed-look-files.ts', import.meta.url).href)) as Files
})

describe('the installed app follows the character', () => {
  it('is renamed only where it is installed on a Mac', () => {
    const to = (bundle: string) => look.macRename(bundle, 'Ali', '/Users/me')
    expect(to('/Applications/Nino.app')).toBe('/Applications/Ali.app')
    expect(to('/Users/me/Applications/Nino.app')).toBe('/Users/me/Applications/Ali.app')
    for (const other of ['/Volumes/Nino/Nino.app', '/Users/me/Downloads/Nino.app', '/private/var/folders/x/AppTranslocation/1/d/Nino.app', '/Applications/Tools/Nino.app', '/Applications/nino']) expect(to(other)).toBeNull()
  })

  it('writes an icon file that Windows reads', () => {
    // Half see-through red in the top left corner, and nothing else.
    const pixels = Buffer.alloc(16 * 16 * 4)
    pixels.set([0, 0, 128, 128])
    const png = Buffer.from('picture')
    const ico = look.icoFrom([{ size: 16, pixels }, { size: 256, png }])
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 2])
    expect([ico[6], ico[22]]).toEqual([16, 0])
    const part = (i: number) => ico.subarray(ico.readUInt32LE(18 + 16 * i), ico.readUInt32LE(18 + 16 * i) + ico.readUInt32LE(14 + 16 * i))
    expect(part(1)).toEqual(png)
    const small = part(0)
    expect(small.length).toBe(40 + 16 * 16 * 4 + 16 * 4)
    expect([small.readUInt32LE(0), small.readInt32LE(4), small.readInt32LE(8), small.readUInt16LE(14)]).toEqual([40, 16, 32, 32])
    // The top row comes last, in full color with its transparency beside it.
    expect([...small.subarray(40 + 15 * 64, 40 + 15 * 64 + 8)]).toEqual([0, 0, 255, 128, 0, 0, 0, 0])
  })

  it('finds the installer’s notes the way the installer names them', () => {
    // What electron-builder's own UUID.v5 gives for the same id.
    expect(look.installerKey(look.APP_ID)).toBe('e43226c0-129a-5589-ad02-6bd974e7e333')
  })

  it('covers an installed Linux launcher with one that hides once the app is gone', () => {
    const installed = '[Desktop Entry]\nName=Nino\nName[tr]=Nino\nExec=/usr/bin/nino %U\nIcon=nino\nType=Application\nStartupWMClass=Nino\n\n[Desktop Action New]\nName=New chat\nExec=/usr/bin/nino --new\n'
    const own = look.launcherFor(installed, 'Ali', '/home/me/ali.png')
    const [main, action] = own.split('\n\n')
    expect(main!.split('\n')).toEqual(['[Desktop Entry]', 'Name=Ali', 'Icon=/home/me/ali.png', 'TryExec=/usr/bin/nino', 'Exec=/usr/bin/nino %U', 'Type=Application', 'StartupWMClass=Nino', 'X-Nino-Character=ali'])
    expect(action).toContain('Name=New chat')
    expect(look.ownLauncher(own)).toBe(true)
    expect(look.ownLauncher(installed)).toBe(false)
  })
})
