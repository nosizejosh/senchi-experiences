## 2027-01-01 — D529: An owner's spreadsheet is read on their own device, and only the cars they say are sent

- **Decision (#1119):** an owner types in a sheet on the page, pastes rows, or chooses an .xlsx or .csv with their own column names.
  - **The file never leaves the device.** The page reads the first sheet as plain values: a formula counts as what it last showed, a link as its words. Nothing in it is run, followed or kept. Only the cars that are ready go to the server, which checks each one as a car typed by hand is.
  - **Two looks before anything is saved:** do these columns match (ours are offered, they confirm), then what will be added, changed and left, with what is wrong beside its cell. The good rows save without the rest.
  - **A car is known by its number plate,** however it is written. A second upload never makes a double, an empty cell changes nothing, and a car that isn't in the file is left alone. A row that looks like a car of theirs under another plate is asked about: **Same car, new plate** or **Another car**. DVLA gives every vehicle a new plate from February 2027 to the end of 2028, so this will be common.
  - **"How many: 3" is three cars,** each asked for its plate. Seats written "14+1" are asked about, offering 14. A price by the day and by distance in one row is asked about, never guessed (D528). So are an amount we can't be sure of ("700,00"), and who drives when the file gives day prices and never says. A total at the foot is left out, and we say so.
  - **What we read of a new car is said in full before it is added:** its type, seats, price and driver, with **Leave this one out** beside it. A column for a week, a month, an hour or dollars is left out, never taken for a day in cedis.
  - **Nothing typed is lost:** the sheet on the page stays as it was while a file is open over it, and when a save or the list fails. What they put right in a file stays when they go back to its columns.
  - **The sheet on the page has a car's details, not its price or How many.** With the price's nine columns it was wider than a laptop; prices are on their own tab, several cars at a time. Our spreadsheet to download has them all.
  - **Phone numbers aren't read.** A column of them is left out unless the owner chooses otherwise, and it has no field to go to.
  - **The library is `fflate`** 0.8.4, MIT, no dependencies, 9 KB as sent, on this page alone. It only unpacks and packs the .xlsx; finding the cells in it is our own code. read-excel-file is four packages, exceljs is large and old, and the current SheetJS isn't on npm.
  - Limits are settings: rows read at once (300) and the file's size (2 MB). What a part of an .xlsx may unpack to is fixed.
- **Why:** owners have a list already, and typing twenty cars again is why they wouldn't start. Reading it here means there is no stranger's file on our server to store, scan or forget.
- **Replaces:** nothing; adds to D527.
- **Migration:** none.
