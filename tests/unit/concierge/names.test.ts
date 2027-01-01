/**
 * The names a guest types are taken out before the concierge's model or its
 * kept conversation has them (#1201, D239, D523), and the places, days and
 * things they ask for are left as they were typed.
 */
import { describe, expect, it } from 'vitest'
import { scrubNames } from '../../../layers/concierge/server/lib/guestNames'
import { scrubGuest } from '../../../layers/concierge/server/lib/guestWords'

const X = '[name removed]'

describe('a name a guest types is taken out (#1201)', () => {
  it.each([
    // Who they are
    ['I\'m Ama Mensah', `I'm ${X}`],
    ['im ama mensah, 4 of us on saturday', `im ${X}, 4 of us on saturday`],
    ['My name is Xanthe Darling and I want a boat', `My name is ${X} and I want a boat`],
    ['my name is xanthe, how much is lunch', `my name is ${X}, how much is lunch`],
    ['Hello, this is Kofi. Is Saturday open?', `Hello, this is ${X}. Is Saturday open?`],
    ['I am Xanthe. Is Saturday open?', `I am ${X}. Is Saturday open?`],
    ['HI IT IS KWAME BOATENG, PRICE FOR TWO', `HI IT IS ${X}, PRICE FOR TWO`],
    ['Name: Xanthe Darling', `Name: ${X}`],
    // Who is coming, and whose day it is
    ['It\'s my wife Xanthe\'s birthday', `It's my wife ${X}'s birthday`],
    ['It’s Abena’s birthday on Saturday', `It's ${X}'s birthday on Saturday`],
    ['me, Kojo and Xanthe', `me, ${X} and ${X}`],
    ['my friend is called Xanthe', `my friend is called ${X}`],
    ['My friend Ama booked last week. What did she book?', `My friend ${X} booked last week. What did she book?`],
    ['a proposal for akosua on the 14th', `a proposal for ${X} on the 14th`],
    ['Mr Darling and Dr. Xu are coming', `Mr ${X} and Dr. ${X} are coming`],
    ['lunch for Sarah, Priya & Tom', `lunch for ${X}, ${X} & ${X}`],
    ['Xanthe Owusu-Ansah will pay', `${X} will pay`],
    ['Nana Yaa Asantewaa Boateng is 60', `${X} is 60`],
    ['Xanthe and I want a cruise', `${X} and I want a cruise`],
    ['Something for Xanthe\'s 40th', `Something for ${X}'s 40th`],
    ['Kwame, Xanthe and Zed are coming', `${X}, ${X} and ${X} are coming`],
    ['Xanthe and Kwɛku, and my girlfriend (Zed)', `${X} and ${X}, and my girlfriend (${X})`],
    ['her name is victoria', `her name is ${X}`],
    // In small letters, as most are typed on a phone
    ['my name is dzidzor agbemafle and i need a car', `my name is ${X} and i need a car`],
    ['im kwame dube, price for 2', `im ${X}, price for 2`],
    ['my wife is called xanthe', `my wife is called ${X}`],
    ['my wife\'s name is xanthe', `my wife's name is ${X}`],
    ['surprise for my wife kukua', `surprise for my wife ${X}`],
    // Every other way a name is given
    ['Hi it\'s Xanthe', `Hi it's ${X}`],
    ['Hi, Xanthe here', `Hi, ${X} here`],
    ['Xanthe is my name', `${X} is my name`],
    ['Booked as Xanthe Darkwah', `Booked as ${X}`],
    ['Happy Birthday Xanthe on the cake', `Happy Birthday ${X} on the cake`],
    ['The birthday girl is Xanthe', `The birthday girl is ${X}`],
    ['a table for the Xanthe family', `a table for the ${X} family`],
    ['Lunch for Grace, Mercy and Patience', `Lunch for ${X}, ${X} and ${X}`],
    ['Guests: Sedinam, Kukua, Elorm and Nhyira', `Guests: ${X}, ${X}, ${X} and ${X}`],
    ['name on the cake: Xanthe', `name on the cake: ${X}`],
    // Signed
    ['Is the cruise on? Thanks, Xanthe', `Is the cruise on? Thanks, ${X}`],
    ['Can we swim there?\n- Xanthe', `Can we swim there?\n- ${X}`]
  ])('%s', (typed, sent) => {
    expect(scrubNames(typed)).toEqual({ text: sent, removed: true })
  })
})

describe('places, days and what they ask for stay (#1201)', () => {
  it.each([
    'I\'m looking for a quiet weekend near Akosombo',
    'I am Ghanaian and my wife is British',
    'I\'m in Accra, this is Ghana\'s best season',
    'This is for Easter Sunday or Christmas',
    'My husband and I want the Dodi Island cruise and Afrikiko Riverside lunch',
    'From Kwame Nkrumah Circle or Tetteh Quarshie Interchange to Senchi',
    'Is it near the Alisa Hotel or Kofi Annan Centre?',
    'pick me up at kwame nkrumah circle, or tetteh quarshie interchange',
    'from kofi annan centre to the nkrumah mausoleum',
    'I\'m Coeliac and my wife is Diabetic. My son is Autistic, I\'m Gluten free',
    'This is Urgent. It\'s Amazing. I\'m Based in Accra and my mum is Wheelchair bound',
    'It\'s Easter, it\'s Saturday, it\'s Lunch for six. Is it called Wli Falls?',
    'It is for lunch, it\'s ok. Happy birthday cake please',
    'I am planning ahead and im looking for a boat',
    'it\'s for my wife, she is called up to work at 4',
    'my friend may come, my sister will drive, my boss wants a receipt',
    'Our name is not on the list',
    'Call me tomorrow, call me on WhatsApp',
    'The Name of the cruise? Name one more stop',
    'Price it for 3 with the return car from Accra.',
    'Add Dinner On Friday For Two',
    'PRICE FOR TWO WITH LUNCH ON SATURDAY PLEASE',
    'Is there wifi, jollof, a DJ and Star beer? Max 5 people',
    'My mum uses a stick. Can we do Shai Hills, Aburi Gardens and Wli Falls in May?',
    'We\'d love a joy ride with grace and no rush. Mark it as a surprise',
    'Thanks, see you then',
    'This is too Expensive',
    'call me on [number removed] please'
  ])('%s', (typed) => {
    expect(scrubNames(typed)).toEqual({ text: typed, removed: false })
  })
})

describe('everything a guest types to the concierge goes through one filter', () => {
  it('takes out the name, the number, the email and the code together', () => {
    expect(scrubGuest('I\'m Ama Mensah, 024 123 4567 or ama.mensah@example.com, booking SNCH-7KQ2MD')).toEqual({
      text: `I'm ${X}, [number removed] or [email removed], booking [code removed]`, removed: ['email', 'code', 'phone', 'name']
    })
    expect(scrubGuest('Lunch for 4 on Saturday')).toEqual({ text: 'Lunch for 4 on Saturday', removed: [] })
  })
})
