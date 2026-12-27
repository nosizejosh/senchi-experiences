import { describe, expect, it } from 'vitest'
import { carWords } from '../../../layers/catalogue/shared/utils/pickup'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { rideKey, vehicleOf } from '../../../layers/catalogue/shared/utils/vehicles'

describe('the vehicles of a ride (#1012, D419)', () => {
  it('has words of its own for each, and is a car unless the host said otherwise', () => {
    expect([vehicleOf('minibus').many, vehicleOf('bus').many, vehicleOf('big_car').one]).toEqual(['minibuses', 'buses', 'big car'])
    expect([vehicleOf(null).one, vehicleOf('rocket').one]).toEqual(['car', 'car'])
  })
  it('is one ride however the host typed it', () => {
    expect(rideKey(' Ride  back to Accra ')).toBe(rideKey('ride back to ACCRA'))
    expect(rideKey('Ride to Accra')).not.toBe(rideKey('Ride back to Accra'))
  })
  it('is named on the plan\'s lines, with any number of seats (#1083)', () => {
    const bus = { product: 'bus', label: 'Bus', kind: 'transfer', priceBasis: 'car', guestPricePesewas: 70000, maxGuests: 22, bookingMode: 'instant', rules: [], exceptions: [], unit: vehicleOf('bus') } as unknown as QuoteStop
    const line = (stop: QuoteStop, guests: number) => quoteDay([stop], { date: '2027-03-06', guests, depositPercent: 100 }).lines[0]!
    expect([line(bus, 22).unitLabel, line(bus, 23).unitLabel, line(bus, 23).amountPesewas, line(bus, 23).note]).toEqual(['1 bus', '2 buses', 140000, 'Up to 22 people a bus'])
    expect(line({ ...bus, unit: undefined }, 23).unitLabel).toBe('2 cars')
    expect([carWords(1, { people: 5, bags: 5 }, 14, 14, vehicleOf('minibus')), carWords(2, { people: 20, bags: 5 }, 14, 14, vehicleOf('minibus')), carWords(1, { people: 2, bags: 1 }, 4, 4)])
      .toEqual(['A minibus for up to 14 and 14 big bags', '2 minibuses for 20 people and 5 big bags', 'A car for up to 4 and 4 big bags'])
  })
})
