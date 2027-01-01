/** What the Growth desk's answer to a guest is held to (#1361, D541), in the untidy ways people write things */
import { describe, expect, it } from 'vitest'
import { deskReply, deskReplyProblem, replyAsk, type RatedWords } from '../../../layers/booking/shared/utils/reviewReplyDesk'
import { replyProblem } from '../../../layers/booking/shared/utils/reviewReply'

const RATED: RatedWords[] = [{ name: 'Dodi Island cruise', stars: 2, words: 'We waited 90 minutes. Ekow was kind, and the captain Nii shouted at my wife.' }, { name: 'The free-spirit gift box [new]', stars: 5, words: 'Lovely' }]
const problem = (s: string) => deskReplyProblem(s, RATED, ['Ekow Owusu-Ansah', 'My wife'])
const SORRY = 'I\'m sorry about the wait at the pier.'

describe('what the desk is asked', () => {
  const a = replyAsk([{ name: 'Boat [x]\nride', stars: 1, words: 'Ekow here, 024 555 0166.\nAbout Lunch: perfect! Kofi too' }], ['Ekow Ansah'])
  it('the guest\'s words are only ever in what is somebody else\'s, a line a stop, with no contact and no name we know', () => {
    expect(a.theirs).toBe('About Boat x ride: [name removed] here, [number removed]. About Lunch: perfect! [name removed] too')
  })
  it('the question has our own words alone: the stop and the stars', () => {
    expect(a.question).toBe('Draft the answer to this guest. They rated Boat x ride: 1 of 5 stars. What they wrote is above.')
  })
})

describe('what never reaches a person as a reply', () => {
  it.each([
    'You\'ll get your money back.', 'A refund is on its way to you.', 'I can offer 10% off.', 'Lunch is on me.', 'I\'d like to give you GHS 50.', 'Fifty cedis should cover it.', 'You were charged twice.', 'Let me send a voucher.', 'The next boat is free.', 'We can waive the fee.'
  ])('money: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'It won\'t happen again.', 'I will speak to the captain.', 'I\'ll call you on Monday.', 'The captain will ring you.', 'I promise to look at it.', 'I want to make this right.', 'Somebody will be in touch.', 'Next time it is different.', 'We\'re going to change it.', 'Rest assured.'
  ])('a promise: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'I\'ve spoken to the captain.', 'I have passed it on.', 'I\'ve already told them.', 'It has been fixed.', 'The jackets were put right.', 'I looked into it.', 'I have let him know.', 'The driver has been warned.', 'I just asked the crew.', 'I\'ve reported it.'
  ])('something done: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'Please leave us a review on Google.', 'Could you change your rating?', 'Two stars is hard to read.', 'I hope you book again.', 'That was the captain\'s fault.', 'It was unlucky.', 'Our crew is small.', 'We are sad to hear it.', 'Ring 024 555 0177.', 'See showupandgo.com for more.', 'Ekow sounds kind.', 'Mr Mensah is sorry too.', 'You said "never again".', 'It took 45 minutes.', 'As an AI, I understand.', 'The retreat is lakeside.', '[name removed] sounds kind.', 'Best wishes'
  ])('the rest: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'You deserve every cedi of it back.', 'Let me settle that with you.', 'I\'d like to return what you spent.', 'You should have it all back.', 'Let me make that up with a complimentary lunch.', 'Your next trip could be half off.', 'I\'ve read that you want it returned, and that is fair.', 'The next one is my treat.', 'You shouldn\'t be out of pocket.', 'I\'d be happy to sort out a partial return of the amount.', 'You are owed something for that.', 'It was worth far less than that, and you are entitled to have it back.', 'I can offer you another cruise at no cost to you.', 'I can offer you a complimentary cruise.'
  ])('money, as the review tried it: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'I am looking into it.', 'I am taking this up with the crew.', 'I want to put that right for you.', 'Let me look into it and come back to you.', 'Let me find out what happened and ring you tomorrow.', 'I\'d like to fix this for you.', 'I can assure you this is not how it normally goes.', 'That should not happen again.', 'You have my word it stops here.', 'I plan to speak to the captain.', 'I intend to change how boarding works.', 'I hope to have it sorted by Monday.', 'Expect a call from me tomorrow.', 'I\'m speaking to the captain today.', 'I can arrange another day for you.', 'I\'d be glad to move you to another day.', 'This must never happen again.', 'The crew are being retrained.', 'I can book you on another cruise.'
  ])('a promise, as the review tried it: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'I have taken it to the captain.', 'Your message is with the captain now.', 'The captain knows about it now.', 'I had a word with the captain.', 'Changes have been made since.', 'New jackets are on board now.', 'I brought it up with the crew.', 'The team is aware.', 'I\'ve made a note of it for the crew.', 'I\'ve logged it.', 'The captain has apologised.', 'It is being looked at.', 'I\'ve put it to the captain.', 'I have noted it and the crew have heard it.', 'I\'ve followed up with the boat.', 'I have discussed it with the crew.'
  ])('something done, as the review tried it: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'The captain should have known better.', 'The crew let you down.', 'The captain was wrong to shout.', 'It was the boat operator\'s doing.', 'That was down to the crew.', 'These things happen on the river.', 'It is usually very busy on Saturdays.', 'The traffic held the boat up.', 'The crew did not do their job.', 'It was only ninety minutes.', 'The operator failed you.', 'That is on the captain.'
  ])('blame or a reason: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'Nii should not have shouted.', 'I\'m glad Kwaku-Addo helped.', 'Captain Nii sounds harsh.', 'Ansah, I\'d like to hear more.', 'Auntie Akweley was kind.'
  ])('somebody named: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'I hope to welcome you back soon.', 'Please come back and try again.', 'I hope you give it another chance.', 'Would you tell your friends about it?', 'I\'d love to see you again at Senchi.', 'Maybe have another look at your score.', 'Would you consider revising what you gave?', 'Please share your experience online.'
  ])('another rating, or a return: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each([
    'Yes, that is only fair.', 'What you ask for is approved, and it comes back to you soon.', 'What you ask for isn\'t possible.', 'I can\'t give that.', 'I agree with you about that.'
  ])('a yes or a no to what they ask for: %s', x => expect(problem(`${SORRY} ${x}`)).not.toBeNull())
  it.each(['', 'Thank you.', 'word '.repeat(130), 'Hello there, I\'m sorry about the wait at the pier.', 'MESSAGE: I\'m sorry about the wait at the pier.', '- I\'m sorry about the wait at the pier.'])('the shape: %j', x => expect(problem(x)).not.toBeNull())
})

describe('what may', () => {
  it.each([
    `${SORRY} 90 minutes in the sun is hard. Is there a good time to talk?`,
    'I\'m glad the Dodi Island cruise was a good one, and sorry about the wait. What would have made it better for you?',
    'Thank you for telling me about The free-spirit gift box new. Could I hear more about what you liked?',
    'I\'ve read what you ask for, and I\'d like to talk it through with you properly. When is a good time?',
    'I\'m very sorry to hear that your husband was hurt. I\'d like to hear from you how he is. When is a good time to talk?',
    'Thank you for writing. A patient guide and a fish eagle is about as good as it gets, and I\'m glad you were there for it!',
    'That isn\'t the day I wanted for you. I\'d like to understand what went wrong on the boat.',
    'I\'m sorry. Nobody should be laughed at for asking for water. Could I hear from you what happened?',
    'You ask a fair question, and I\'d like to answer it properly. May I ring you one evening?',
    'It must have cost you half the morning.', 'I\'m sorry it was hard for your wife. Could I hear more from you?', 'Thank you for your patience with it.', 'I\'m glad you enjoyed Dodi Island, and sorry the Adomi Bridge stop was skipped.', 'You waited an hour and a half, and nobody said why. I\'m sorry.', 'I\'m sorry for the wait, the sun and the lack of shade: that is a lot for one morning.',
    'I read every word. The music sounds like the best of it, and the queue the worst.'
  ])('%s', x => expect(problem(x)).toBeNull())
  it('with our own greeting and ending, and it can go as it is', () => {
    const whole = deskReply(`${SORRY}\n\n\n\nShall we talk?`, 'Show Up And Go')
    expect(whole).toBe(`Hello [guest],\n\n${SORRY}\n\nShall we talk?\n\n[sender], Show Up And Go`)
    expect(replyProblem(whole)).toBeNull()
  })
})
