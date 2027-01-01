## 2027-01-01 — D528: A car is priced one way, chosen first, and the guest pays for fuel on a day's hire

- **Decision (Josh, 1 January 2027; #1118):** an owner first chooses how a car is priced, then fills in that form alone. The ways never mix, and each car has its own.
  - **By the day:** an area, a day inside it, a day outside it, and whether it comes with a driver: always, optional (with what a driver adds a day) or never. One of the two days may be left empty: the car doesn't go there.
  - **By distance:** a kilometre, and the least for a trip. Always with a driver.
  - **On a meter:** what it starts at, then a kilometre. Always with a driver. We work out the trip from the map and the guest pays before it, so a reading of the meter never changes what was paid.
  - **Fuel.** On a day's hire the guest pays for it. By distance or on a meter it is in the price. Who pays on a day's hire is a setting (`dayFuel`).
  - **Areas** are a list for each country (the setting `fleet.areas`): its cities and its regions, starting with Ghana's sixteen regions and six cities. An area a car is priced by can't be taken off.
  - The server and the database both refuse a price with two ways in it.
- **Why:** owners quote in all three ways, and a day in Accra and a day out of it are two prices. Showing every box at once was tried in the design and turned down.
- **Left for later:** quotes from these prices are #1121, which spoke of a price for each *kind* of vehicle; it is now for each car. A car hired only without a driver can be listed, and doesn't go until the insurer has said that guests may drive: a setting (`selfDrive`), no to start.
- **Replaces:** nothing.
- **Migration:** none of its own (D527's).
