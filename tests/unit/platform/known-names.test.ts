/** Names out of words that go to an AI model (D239): what is known to be one, and nothing else */
import { describe, expect, it } from 'vitest'
import { withoutNames } from '../../../layers/shared/shared/utils/knownNames'

describe('names we know, out of what somebody typed', () => {
  it.each([
    ['whole, in part and in capitals', 'Ekow was here, EKOW Ansah too. Ansah!', ['Ekow Ansah'], '[name removed] was here, [name removed] too. [name removed]!'],
    ['either side of a hyphen', 'This is Mr Ansah, Owusu-Ansah on the form. Owusu!', ['Selorm Owusu-Ansah'], 'This is Mr [name removed], [name removed] on the form. [name removed]!'],
    ['with an s after it', 'Selorm\'s boat', ['Selorm'], '[name removed]\'s boat'],
    ['an accent typed in two ways', 'José was late', ['Jose\u0301 Mensah'], '[name removed] was late'],
    ['never inside another word', 'the amazing esidom view, yawning', ['Ama'], 'the amazing esidom view, yawning'],
    ['a day name nobody gave', 'Ask for kofi, Ekua or Auntie Esi Mensah', [], 'Ask for [name removed], [name removed] or Auntie [name removed] Mensah'],
    ['not a part of two letters, nor a title', 'Jo and the Mr went', ['Jo B', 'Mr The Tetteh'], 'Jo and the Mr went'],
    ['not the words around a name', 'the boat and the lunch, with my wife and the family', ['Mr and Mrs Tetteh', 'My wife', 'The Tetteh family'], 'the boat and the lunch, with my wife and the family'],
    ['a name that is a word, by its capital', 'no patience left, said Patience', ['Patience Tetteh'], 'no patience left, said [name removed]'],
    ['with signs a pattern would read', 'a (b) c', ['(b) x'], 'a [name removed] c'],
    ['none', 'nobody known', [], 'nobody known']
  ])('%s', (_, text, names, want) => expect(withoutNames(text, names)).toBe(want))
})
