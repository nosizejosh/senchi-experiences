## 2027-01-01 — D532: The fuel a guest buys on a day's hire is our estimate, beside the price and never in it

- **Decision (Josh, 1 January 2027, #1121):** on a day's hire the guest pays for the fuel (D528), so beside its price we say what it may come to: "GH₵1,994 + about GH₵347 fuel".
  - **What it is:** the trip's kilometres there and back, the litres a vehicle of that sort uses for 100 km, and the price of a litre, to the cedi. Cars and big cars on petrol, minibuses and buses on diesel.
  - **Never money:** it is in no total, nobody is charged it and no owner is paid it. Wherever a price is given it is a field of its own, called an estimate (`fuelEstimatePesewas`).
  - **Which car is lowest** counts the two together, so a day's hire doesn't look cheaper than it is.
  - **None** by distance, on a meter, or when `dayFuel` says the owner pays: fuel is then in the price.
- **The numbers are settings** in System → Cars for hire: GH₵13.80 a litre of petrol and GH₵17.28 of diesel, as GOIL's board had them on 1 January 2027 (3news.com). Star Oil's petrol, GH₵12.24, was the lowest any station may charge until 15 January, so it isn't what most guests will pay. Prices can change every two weeks. The litres (9, 12, 12 and 22 for 100 km) are our own guess until an owner's are measured.
- **Why:** a guest comparing a day's hire with a price by the kilometre is comparing a price without fuel to one with it.
- **Replaces:** nothing. Builds on D528.
- No migration.
