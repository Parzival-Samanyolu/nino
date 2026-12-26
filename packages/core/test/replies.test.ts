import { describe, expect, it } from 'vitest'
import { quickReplies } from '../src/replies.js'

describe('quick replies', () => {
  it.each([
    ['The tests pass now.\n\nShould I commit this?', ['Yes', 'No']],
    ['I found the bug. Do you want me to fix it?', ['Yes', 'No']],
    ['Want me to open **login.tsx** too?', ['Yes', 'No']],
    ['Is that the right file?', ['Yes', 'No']],
    ['Testler geçti. Şimdi düzelteyim mi?', ['Evet', 'Hayır']],
    ['Devam etmemi ister misiniz?', ['Evet', 'Hayır']],
    ['Səhvi tapdım. Düzəltməyimi istəyirsiniz?', ['Bəli', 'Xeyr']],
    ['Нашёл ошибку. Хотите, чтобы я её исправил?', ['Да', 'Нет']],
    ['Продолжить?', ['Да', 'Нет']],
    ['Dark or light?', ['Dark', 'light']],
    ['Two ways:\n\n1. **Postgres:** heavier, but safe.\n2. **SQLite:** one file.\n\nWhich one do you want?', ['Postgres', 'SQLite']],
    ['Which color should the button be?\n\n- Black\n- White\n- Gray', ['Black', 'White', 'Gray']],
    ['İki yol var:\n- Postgres\n- SQLite\n\nHangisini istersiniz?', ['Postgres', 'SQLite']],
  ])('%j', (text, want) => expect(quickReplies(text)).toEqual(want))

  it.each([
    ['Done. Changed 3 files.'],
    ['What should the page be called?'],
    ['Why is it slow? Because it loads twice.'],
    ['Should I use tabs or do you want me to keep the spaces that are there now?\n\nI kept them for now.'],
    ['I fixed:\n\n- the login page\n- the cart\n\nWhat next?'],
    ['Which of these is it?\n\n1. A very long answer that goes on and on, much longer than any button could show on one line\n2. No'],
    ['Would you like the short one or the long one that has every detail in it?'],
    ['```sh\nshould i?\n```'],
    ['> Should I go?'],
    [''],
  ])('nothing for %j', (text) => expect(quickReplies(text)).toEqual([]))

  it('stays quick on long text', () => {
    const t = performance.now()
    quickReplies(`${'- a '.repeat(20000)}\n${'x '.repeat(50000)}?`)
    expect(performance.now() - t).toBeLessThan(200)
  })
})
