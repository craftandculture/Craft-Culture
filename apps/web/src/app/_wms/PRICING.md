# Pricing Manager — Implementation Reference

`/platform/admin/pricing-manager`. One screen for import cost, in-bond (B2B) and
private-client pricing across landed and in-transit stock.

Most of this file is about **keys and definitions**, because that is where every
fault has come from: two places asking the same question differently, and the
difference showing up as work disappearing. Read the two sections below before
changing a query.

---

## The two questions that are not the same question

**Released** — someone has cleared this wine for sale. One flag.

**On the price list** — a customer can actually see it. Released **and** not held
for its owner **and** carrying an HS code **and** having a cost to price from.

Conflating them cost most of a day. A badge that said "on price list" while
meaning "released" sent us rebuilding the release model on a false premise; the
wines in question were held for their owner and had never been listed.

- the row badge answers **listed**, and names what is blocking when it is not
- the `Released` / `Not released` chips answer **released**
- the `On price list` / `Not on price list` chips answer **listed**, from
  `isListedHolding()` (`utils/pricingRowFlags.ts`), the rule the catalogue
  itself lists by, and negated for the inverse

**Landed stock does not need a release to be listed** (Dec 2026). It is listed
when a row passes `onPriceListConditions` and the holding has a price (or a
live member offer). The chips used to demand a release and a *typed* import,
so the Pricing Manager said 194 wines were listed while the catalogue carried
409. Requiring release for landed stock would delist hundreds at once, so the
release gate stays on in-transit lines only (`inboundPricingGate`).

Re-costing no longer clears the release. The row says **"cost changed since
released: re-check"** instead, from the price history.

Filters combine (AND). `Released + Not on price list` is the working queue:
finished work a customer still cannot see.

---

## Keys

### Prices are pack-agnostic

`wms_product_pricing` is keyed on `lwin18`, but a price is **per bottle**, so it
belongs to the wine, vintage and bottle size — not the pack. A repacked six into
singles must inherit it. Every read joins through `lwinPakKey()`
(`1104653-2020-06-00750` → `1104653-2020-00750`); bottle size is deliberately
kept, because a magnum must not inherit a 75cl price.

**Writes must match.** They used to key on the exact LWIN18 and upsert on that
conflict, so a wine whose price row was created as a 6-pack could not be edited
from its 2-pack line: the write minted a second row nobody read, and `MAX()`
across both kept returning the old figure. Clearing a cost override did nothing
at all.

Use `writeProductPricing()` for every pricing write. It updates every row sharing
the pack-agnostic key and inserts only when there is none.

### A wine several owners hold is priced per owner

`wms_product_pricing` is one row per wine, so an override or margin set for
Crurated's Montille Bourgogne Blanc moved Ihab's too (a +$11.64 override took
Crurated's in-bond from $35.11 to $49.06; clearing a Dancer override changed
Ihab's row). Every pricing write now takes the row's `ownerId`.

- A wine **one** owner holds keeps its single shared row, exactly as before.
- The first owner-specific write to a wine **several** owners hold gives every
  holder a row in `wms_owner_product_pricing`, copied from the shared one (so
  nothing moves at the fork); from then on each owner's row is read and
  written on its own. Release, notes and the import's source stay on the
  shared row: they belong to the wine.
- Reads take the owner's row through `ownerPricingJoin()` / `ownerPriced()`
  (Pricing Manager rows and KPIs, the catalogue, the stock overview, the
  consignment statement's cost). The whole owner row stands in, not field by
  field — an owner clearing an override means cleared.
- In-transit lines read it too, with `ownerPricingJoin(ready, 'inbound')`: the
  owner is the LINE's owner, `inboundLineOwner()` = the line's
  `override_owner_id`, else the shipment's partner, and the wine is
  `inboundLineKey()` (so an unmapped line finds the price typed for it).
- **An in-transit owner with no row of their own reads the shared row only
  when nobody else holds the wine** (`inboundSharedRowIsOwn`, exposed as
  `opp.opp_shared_ok`). Otherwise the shared row is someone else's: the line
  prices from its own shipment figures and its owner's rates, and another
  owner's release does not publish it (`ownerReleasedAt`). Writes count
  in-transit holders too, so a price typed for one of two in-transit owners
  forks the wine rather than landing on the shared row. Until Dec 2026 they read only the shared
  row, so Jon de Jager's SHP-0040 showed Cru Wine's Siepi override and C&C's
  freight, and Sophie's saves for Jon were accepted but never shown.
- Rows say who else holds the wine ("also held by … · priced per owner"), and
  "last sold" is per owner where the sale's stock line is known.
- `ownerPricingReady()` guards every read: until the table exists the join is
  an empty row of the same shape, never a reference to a missing table.

### Cost belongs to the lot, not the wine

Import cost is read per stock row through `lotShipmentCost()`: the line on the
shipment that stock arrived on, then the same supplier SKU, then the exact
LWIN18, and only then the latest line for the wine anywhere (repacks, and stock
with no shipment recorded) — preferring there a line with a cost, on an
inbound shipment that has reached us.

**A price comes from one lot; a valuation from every lot.** Prices read
`pricingLotShipmentCost`: every row of a wine and owner resolves to the
newest ON-HAND row's lot, chosen from all the owner's rows, not the rows a
query keeps (the catalogue keeps only available rows, so it once priced from a
different lot than the Pricing Manager). Stock at cost, in the tiles and in
Stock Explorer, takes each row's own lot (`getStockValuationRows` →
`valuePricingRow`). It used to be that last rule alone, so two lots of
one wine shared whichever cost arrived last — Ihab's village Chambolle took the
Clos des Danguerins price, his Montille took Crurated's.

Rows are therefore one per wine **per owner**. Manual import prices, overrides,
transfers and sell prices still live on the shared `wms_product_pricing` row,
so editing them changes every owner's row of that wine.

Where the stock's own invoice line sets the cost (`lotInvoiceCost()`), a typed
import price would be ignored, so the Pricing Manager shows the Import cell
read-only with the shipment number, and `setImportPrice` refuses a typed price
for it. Use Override, or correct the invoice in Logistics. In-transit lines
are not affected: a typed price wins there.

### One price model, one set of flags

`pricePricingManagerRow` is the only place a price is worked out:

- **Landed** = import + logistics + transfer + override, rounded to the cent.
  Logistics (`logisticsPerBottle`): a per-line figure, else the live freight,
  else $22.50 for C&C's own wine, else $0. Spirits/RTD never take live freight
  or the fallback. In-transit lines follow the same rule (no flat $20).
- **In Bond** = landed / (1 − In Bond %), rounded to the cent. **PC** = In Bond
  / (1 − PC %), rounded. Spirits/RTD: one price, PC = In Bond.
- Case prices are `casePrice()`: the bottle price to the cent × pack.
- A PC price is saved on the owner's own pricing row (`writeSellingPrice`);
  old `wms_owner_pricing` values are still read as `ownerPcPrice`.
- Apply Margin stores a PC **margin**, never a dollar price, so PC follows
  cost. A stored price under today's In Bond is flagged (`pcBelowInBond`).

The filter chips (no cost, unpriced, below cost, listed) are answered over the
priced rows by `pricingRowFlags` / `isListedHolding`, at the price list's
rates; the tiles count with the same flags.

A wine several owners hold lists at the **lowest** owner's price (landed and
in transit alike), so the list always carries a price an owner set
(`priceListPrice`). An owner with no price is left off the line, bottles and
all.

### The KPI tiles are the rows, added up

The Pricing Manager tiles (stock at cost, In-Bond value, PC value, C&C profit,
blended margin, unpriced, below cost) are summed on the page by
`summarisePricingManagerRows()`, which prices every on-hand row with
`pricePricingManagerRow()` and the same rates as the table. They used to be
priced in SQL with the margin tiers and PC on landed cost, which the rows never
used. The margin tiers (`wms_pricing_bands`) are now read by nothing in pricing;
the setting and its data are kept.

### An in-transit line is its LWIN *or its product name*

Most in-transit stock arrives from a supplier's spreadsheet with no LWIN, so the
row identifies itself as `COALESCE(lwin, product_name)`. Anything matching those
rows must use `inboundLineKey()`. Keying on the LWIN column alone matches `NULL`
and silently excludes exactly the lines that need attention most.

### "Has a cost" means three things

A manually entered import price, the shipment's own figure, **or** an override.
Asking for one of the three puts hand-priced wines into the queue of unpriced
work while their badge reads priced.

---

## Owner scoping

Margins are per owner (`wms_owner_pricing_settings`, keyed on `partner_id`) —
which is why two partner records for one business silently split its pricing.
See the duplicate-partner panel on `/platform/admin/partners`.

**Release is not per owner, and should be.** The flag lives on the pricing row,
keyed on the wine, so releasing a wine releases every owner's holding of it. A
client's consignment can be published because we listed ours.

The protection actually in force is `not_for_sale`, set on the shipment and
overridable per line — the catalogue excludes those unconditionally. Client
consignments should carry it.

A per-owner release table was built and reverted (`9789f9e9`). It depended on a
table the deploy never created, because migrations run as `postbuild` and that
step exits quietly without `DB_URL`; every filter touching it failed, the query
retried and gave up, and the screen reported "No products found" against stock
that was there. **To land it again: confirm the migration has run against
production first, then move reads and writes in one change.** Dual-write and
verify before switching reads.

---

## Editing

All five editable cells — price, override, margin, logistics, transfers — commit
on Enter, Tab, Save **and** clicking away. Only Escape discards, and it sets a
flag before changing state so a blur racing the unmount cannot commit the edit
being abandoned. Pricing a shipment is a column of edits; losing one to a stray
click is worse than any amount of confirmation.

Owner rates (In-Bond % / PC %) seed **once per owner**. They used to reseed on
every resolution of their query, so a rate typed just after picking an owner was
overwritten by the server's old value before the blur that would have saved it.

`cases` accepts **0**: a line billed as loose bottles has no case of its own.

---

## Known gaps

- **Release is per wine, not per owner** — see above.
- **The same wine held by two owners** lists at the lower owner's price, so the
  dearer owner's bottles can be sold at it. Listing each owner as its own line
  would break the LPO matcher and the partner API, which key on lwin18.
- **In-transit release is per wine.** For a wine another owner also holds, an
  in-transit line cannot be released on its own (the row says so). A per-owner
  release needs the `wms_pricing_releases` migration confirmed first.
- **Landed-cost feeds pricing before freight is allocated**, so a part-costed
  shipment prices as if it were cheap.
- The landed→in-bond→PC calculation is `pricePricingManagerRow` everywhere
  (rows, export, tiles, in-transit tile, Stock Explorer, catalogue). Do not
  add a copy.

## Price history (Dec 2026)

The pricing tables hold only their latest value, so when SO-00277 (20 Nov) came out 2.88% under the Pricing Manager on every C&C line there was nothing to say what had moved. Every pricing write now also records who changed what, when, from what to what, in `wms_pricing_changes`:

- **Per wine:** everything through `writeProductPricing` (import, override, logistics, transfer, PC price, margins, release) is diffed before and after the write, plus per-owner PC prices (`setOwnerPricing`).
- **Rates that reach every wine an owner holds:** owner settings (`setOwnerSettings`: logistics, in-bond %, PC %), margin tiers (`setBands`) and bulk Apply Margin, one entry each. These are the changes that move an order's prices without anyone touching the wine.

The history never fails a price write (`recordPricingChanges` catches and logs), and `getChanges` reports `available: false` rather than erroring if the table is missing, so the screen never depends on it. Shown on the Pricing Manager as "Price history…" (toolbar) and in each wine's expanded row.
