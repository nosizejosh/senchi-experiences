# Senchi test plan: host brand

The paid add-on that puts a host's logo and colours on its own pages (#142). Run on staging.

## 0. Test data

| What | Value |
| --- | --- |
| Host | **Senchi Retreat**, signed in as its owner; a second account that is a **member** of it |
| Sys-admin | An 82Brands account with two-step sign-in on (sys-admin tests only) |
| Logo link | The test site's address followed by `/icons/icon-192.png`, starting `https://` |
| Colours | Accent `#1F4E79`, text on the accent `#FFFFFF` (8.66:1) |
| Pages | A Senchi Retreat stay on sale (its page is under **Stays**), and the home page |

## A. Set up the brand

### A1. The brand starts off · 2 min · backoffice
**Steps:** As the owner: **Settings** → **Your brand**.

**Expected:** The badge says **Off: guests see the site's brand**. The colours are the site's own (`#C8481A` and `#FFFFFF`), and the contrast line reads 4.78:1 and 4.78:1. Invoices says **No invoices yet**. There is no switch and no way to raise an invoice.

### A2. A pale colour is refused · 2 min · backoffice
**Steps:** Set the accent to `#FFD400`, leave the text on it `#FFFFFF`, **Save brand**.

**Expected:** The contrast line is red with 1.43:1 and 1.43:1. **Not done**: "Text on the accent is 1.43:1; it needs 4.5:1. The accent on a white page is 1.43:1; it needs 4.5:1, so use a darker colour". Reload: nothing changed.

### A3. Black on yellow is still refused · 2 min · backoffice
**Steps:** Accent `#FFD400`, text on the accent `#000000`, **Save brand**.

**Expected:** Not saved: "The accent on a white page is 1.43:1; it needs 4.5:1, so use a darker colour".

### A4. Save the brand · 4 min · backoffice
**Steps:** Fill in the logo link and colours from the test data, **Heading font** Fraunces, **Corners** Barely rounded, registered name "Senchi Retreat", address "Accra–Akosombo road, Senchi". **Save brand**, then reload.

**Expected:** **Brand saved**. After the reload every field holds what you typed. The preview shows the logo, a serif heading, a dark blue link and button with small corners. The badge still says Off.

### A5. A logo link that isn't https · 1 min · backoffice
**Steps:** Change the logo link to `http://example.com/logo.png`, **Save brand**.

**Expected:** Not saved: "A logo link starting https://, or nothing".

### A6. A member can look · 2 min · backoffice
**Steps:** Sign in as the member: **Settings** → **Your brand**.

**Expected:** The fields are greyed out, there is no **Save brand** ("Only owners and admins can change it."), and the billing details are empty.

## B. What guests see

### B1. Off: the site's brand · 3 min · guest
**Steps:** With the add-on off and the brand of A4 saved, open the Senchi stay on a phone.

**Expected:** The header says the site's name. No Senchi logo, no "Booked through", and the usual colours.

### B2. Switch it on · 3 min · sysadmin
**Steps:** **System** → **Organisations**, the menu of Senchi Retreat → **Brand add-on**. Type "Agreed for 2027" under Why, **Switch on**.

**Expected:** **The add-on is on**, the badge says **On: guests see it**.

### B3. On: the stay page on a phone · 3 min · guest
**Steps:** Load the Senchi stay page again.

**Expected:** The header shows the logo with "Booked through" and the site's name under it, over two lines at most, beside the heart and **Ask a person**. Nothing runs off the screen. Headings are in the serif font, the booking button dark blue with small corners.

### B4. Other pages keep the site's brand · 3 min · guest
**Steps:** From the stay page press the logo (the home page), then open **Saved**, then plan any occasion.

**Expected:** Each has the site's name and colours, with no "Booked through".

### B5. An occasion page · 3 min · guest
**Steps:** From the home page open an occasion with at least one stop on sale, where every stop is listed by Senchi Retreat (on the seeded test site every stop is).

**Expected:** The logo and "Booked through" in the header. The page keeps the occasion's own colours and fonts.

### B6. Switch it off · 2 min · sysadmin
**Steps:** **Switch off**, with why. Load the stay page again.

**Expected:** The site's name and colours are back, as in B1.

## C. Invoices

### C1. Raise an invoice · 4 min · sysadmin
**Steps:** On Senchi Retreat's brand page: amount `500`, first day 1 January 2027, last day 31 December 2027, purchase order "PO-7", **Raise invoice**.

**Expected:** **Invoice raised**. The list shows a `BRD-` number, 2027-01-01 to 2027-12-31, GH₵500.00, **To pay**.

### C2. The PDF · 3 min · backoffice
**Steps:** As the owner or the member, press the invoice's number.

**Expected:** A PDF downloads named "Invoice BRD-….pdf": from 82Brands to Senchi Retreat with the address, the purchase order, "Host brand add-on, 2027-01-01 to 2027-12-31", a total of 500.00 and how to pay by bank transfer quoting the number. The billing email is not on it. The owner has no **Record payment** or **Void**.

### C3. The same days twice · 2 min · sysadmin
**Steps:** Raise another for 500 from 1 June 2027 to 30 June 2027.

**Expected:** Not raised: "BRD-… already covers some of those days. Void it first if it is wrong."

### C4. Bad amounts · 2 min · sysadmin
**Steps:** Raise with the amount empty, then with `0.50`.

**Expected:** "Type the amount in cedis, like 500 or 500.50." then "An amount from GH₵1 to GH₵1,000,000".

### C5. Record the payment · 3 min · sysadmin
**Steps:** **Record payment** on the invoice of C1: today, reference "TEST-1". Look at **Mark paid** before ticking the box, then tick it and press it.

**Expected:** **Mark paid** is greyed out until the box is ticked. Then the invoice says **Paid** with today's date, and has no **Record payment** or **Void**.

### C6. Void an unpaid one · 3 min · sysadmin
**Steps:** Raise 500 for 1 January to 31 January 2028, then **Void** with "Raised by mistake". Press its number.

**Expected:** It says **Void** with the reason. The PDF starts "VOID: Raised by mistake".
