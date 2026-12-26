## 2026-12-26 — D363: How many of the group a stop is for is kept on the booking, and a move or a weather change goes by it

- **Decision (#829):** a stop booked for part of the group (#207: two of eight take a car, a flat for eight and one for the ninth) keeps that number on its line, `booking_line.guests` (migration 0115). Empty means everyone.
  - **Change the date** prices, counts and holds the stop for those few. So does a weather change: the next day and a swap are priced for them, and the new stop is theirs too.
  - **One more night after a weather change** (D261) isn't offered to a group in more than one stay: it would be added at one of them only. The guest is told to ask us.
  - **A flight** needs none: its people are on it already (D262).
  - **A stop staff add to a quote** is for everyone, as before, also when it takes the place of one that wasn't.
  - **Flats staff changed on a quote:** when the shares left no longer add up to the group, none is used, and each flat is counted for everyone as before. A quote keeps its price, so it still moves.
  - **Bookings made before this** have nothing kept, and nothing on them says how many, so they are still counted for the whole group. Staff see "now takes 2 cars, not 1 car" before they move one, and can keep the price.
- **Why:** the share was used to price the booking and then dropped. A party of nine in two of Senchi's flats couldn't change its day at all: the small flat was counted for nine, "which now needs 5 rooms".
- **Replaces:** in D348, "a stop for part of the group, which a move counts for everyone (#829)".
