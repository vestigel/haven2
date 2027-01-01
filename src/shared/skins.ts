import { skinTones } from './state.ts'

// These indices are persisted. Keep the original orange jacket at zero.
const jackets = [
  ['Ember', '#ff5128', '#a82720', '#fff5db'],
  ['Lagoon', '#00bba7', '#095665', '#f4ff8a'],
  ['Orchid', '#8550dd', '#382765', '#ffbce3'],
  ['Rally', '#203455', '#121930', '#ffba28'],
  ['Cherry', '#e1265a', '#811342', '#ffe6c3'],
  ['Glacier', '#e8f9ff', '#488ca3', '#2267bc'],
  ['Volt', '#bcf333', '#547824', '#243747'],
  ['Cobalt', '#2466e4', '#162b84', '#72f3ff'],
  ['Mango', '#ffb42c', '#b75419', '#492b55'],
  ['Midnight', '#302f44', '#181327', '#ff498e'],
]
const hairColors = ['#332636', '#824831', '#d89e56', '#472d26', '#c0b1a1', '#392367']
const pants = ['#27304a', '#47384d', '#305950', '#394674']
const cuts = ['short', 'cap', 'long', 'crest'] as const
export const skinCount = jackets.length * hairColors.length * pants.length * cuts.length * skinTones.length

export function validSkin(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < skinCount
}

export function randomSkin(current: number) {
  // Sample uniformly without returning the skin already in the preview.
  const id = Math.floor(Math.random() * (skinCount - 1))
  return id < current ? id : id + 1
}

export function playerSkin(style: number) {
  let id = validSkin(style) ? style : 0
  function select<T>(choices: readonly T[]) {
    const choice = choices[id % choices.length]
    id = Math.floor(id / choices.length)
    return choice
  }
  const [name, jacket, cuff, stripe] = select(jackets)
  return {
    name,
    jacket,
    cuff,
    stripe,
    skin: select(skinTones),
    cut: select(cuts),
    hair: select(hairColors),
    pants: select(pants),
  }
}
