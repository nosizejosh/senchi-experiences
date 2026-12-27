import { describe, expect, it } from 'vitest'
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
})
