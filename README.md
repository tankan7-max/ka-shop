# ka-shop

A first-person online store: customers walk around a 3D snack shop in their
browser, pick snacks off the shelves and send you their order.

It is one web page (`virtual-snack-shop.html`) plus one product list
(`products.json`). There is nothing to install or build.

## Files

| File | What it is |
| --- | --- |
| `virtual-snack-shop.html` | The shop: 3D room, product list, cart and checkout. |
| `products.json` | Everything the shop sells, plus the shop's name and order contact. **This is the file you edit.** |
| `sync-products.py` | Checks `products.json` for mistakes and refreshes the backup copy stored inside the page. |
| `index.html` | Sends visitors of the folder's web address on to the shop page. |
| `inventory.json` | Stock on hand per product id. `0` means out of stock. |
| `inventory.html` | Stock manager page: change quantities, record orders, download the updated `inventory.json`. |
| `delivery.html`, `supabase-delivery.sql` | Packing and delivery page (owner only): takes each order from *Check payment* to *Delivered*. See *Packing and delivery* below. |
| `products.html` | Product manager page (needs the Supabase database): add, edit, hide or delete products, upload pack photos and 3D models. |
| `vendor/` | A copy of the 3D library (three.js 0.160, MIT licence, see `vendor/LICENSE-three.txt`) and its 3D-model loader, so the shop loads nothing from public CDNs and works offline. The page falls back to unpkg / jsDelivr only if this folder is missing. |
| `tools/check-shop.mjs` | A walkability and speed check for the 3D shop (see *Checking the shop* below). |
| `thrift.html`, `thrift.json` | The second-hand shop, *Pre-loved Corner*: a fast browse-and-order page for one-of-a-kind goods. The items and shop details are in `thrift.json`; photos go in `images/thrift/`. See *The thrift shop* below. |
| `thrift-admin.html`, `supabase-thrift.sql` | The thrift shop's owner page, which doubles as its inventory: add and edit items with photos, reserve, mark sold, track what you paid and your profit, export. Needs the Supabase database; run `supabase-thrift.sql` once. See *The thrift shop* below. |
| `bird-hide.html`, `birds.json` | *The Bird Hide*: a 3D wooden hide for watching your bird footage, reached through the door at the back of the snack shop. See *The bird hide* below. |
| `qrcode.js` | The QR code library used for the PayNow code at checkout (MIT licence, by Kazuhiko Arase). |
| `ka.html` | Tan Kwan Ann's professional page: dark, with a spinning 3D ring, an interactive 3D protein structure and a print-to-PDF résumé (two pages from the browser's print dialog). |
| `photowalk.html`, `photowalk-feedback.html`, `supabase-photowalk.sql` | Profile Photo Walk: the sign-up page (Telegram handle → PayNow QR with the amount and reference filled in → details) and the end-of-walk feedback form. Both save to the Supabase database through three functions in `supabase-photowalk.sql`; the pages never read anyone's details. The walk shown is set by `?event=<id>` (default `tiong-bahru-2026-12-20`), with capacity, fee and refund in the `photowalk_events` table. Manage everything in `photowalk-admin.html`. |
| `photowalk-tips.html` | The participants' tip sheet: an interactive map of the 7 spots (Leaflet with OpenStreetMap/CARTO tiles, no API key), a button that opens the whole walking route in Google Maps, the round-by-round pairings with a "My number" picker that shows each person their partners, and the photo tips. The stops, times and pairings are at the top of its script. Linked from the sign-up confirmation. |
| `photowalk-admin.html` | The photo walk owner page, behind the same owner login as `products.html`: confirm payments and mark refunds, edit, add (for cash payers) or delete sign-ups, edit or delete feedback, copy everyone's @handles for the group chat, export CSV, add or edit walks (date, spots, fee, refund, open or closed), and *Delete all for this walk* to remove participants' details afterwards as the sign-up page promises. The database refuses anyone who is not in `admins`, so the page itself holds no data. |
| `ka2.html` | The joke edition, 鲍鱼王 the Abalone King of the Multiverse: an abalone clicker game, royal decrees, a translated résumé and a universe roller. Links back to `ka.html`. |
| `images/`, `Tan_Kwan_Ann_Resume.pdf` | Photos and the résumé download used by `ka.html` and `ka2.html`. `ka-og.jpg` and `ka2-og.jpg` are the pictures shown when each page's link is shared. |
| `data/ka-8z5g.bin` | The backbone of PDB 8Z5G (11,024 amino acids, 52 chains) drawn in 3D by `ka.html`. Data from the Protein Data Bank (free to reuse, CC0). Rebuild it with `tools/make-structure.py`. |
| `fonts/` | The page's fonts, hosted here so it loads nothing from other websites (open licence, see `fonts/LICENSES.txt`). |

## The bird hide

`bird-hide.html` is a many-sided wooden hut. Every clip has its own wall with its own window, and the hut has one side more than there are
clips (for the door and the notice board), so it grows and shrinks with the exhibition: 6 to 9 sides, up to 8 clips. Windows without a clip look out on a
painted wetland. The windows are wide, short slots and each clip hangs, huge, well outside: visitors see a slice of it from the middle of the room and all
of it when they step up to the slot. The
walking controls are the shop's: the round pad and the look button on phones and tablets, W A S D, Shift and drag on a computer. They can also use the
arrows or tap a window or the floor, and pick up the binoculars to zoom in.

The exhibition is meant to change: everything on show comes from `birds.json`. To add a clip, prepare it with
`tools/add-bird-clip.sh <video> <start second> <end second> <name>` (trims it, makes it small, smooths the loop, removes the sound and the
hidden location) and list it:

```json
{ "title": "The Bird Hide", "board": "Seen from this hide", "clips": [
  { "name": "Javan myna", "latin": "Acridotheres javanicus", "place": "", "video": "videos/birds/javan-myna.mp4" }
] }
```

- `title` and `board` (the heading on the notice board) are optional, and so is everything in a clip except `video`.
- Wide and tall (phone held upright) clips both work. They go round the hut clockwise in the order listed, and visitors start facing the
  middle one. Only the windows in view play, to go easy on phones.
- `"hidden": true` keeps a clip off the page. `"sound": true` adds a sound button (prepare the clip with `KEEP_SOUND=1`; listen for voices first).
- Google Photos links do not work here: Google does not let other websites play the files directly. Download the clip first.

## The thrift shop

`thrift.html` is a first-person 3D shop for your second-hand goods. Shoppers walk in (W A S D or arrow keys, drag to look, click
the floor to walk there, or the round pad on a phone), see items standing on shelves with price tags, click one to read about
it, add it to their bag and send the order to your WhatsApp. The room builds itself to fit however many items you list (walls
first, then island shelves), items are grouped by category with signs, and sold items show a red SOLD banner. There is a
door to the snack shop on the right-hand wall, and a **List** button switches to a quick searchable list with filters,
sorting and a 'See it in the shop' button on every item. Devices without 3D get the list automatically; add `?view=list`
to the address to open the list directly. The snack shop's Help
window links to it, and it links back. Every item is one of a kind, so an item can only be in a bag once and sold items are
shown as *Sold* and sink to the end.

**Add or change items** by editing `thrift.json`. Each item looks like this:

```json
{
  "id": "levis-jacket",
  "name": "Levi's denim jacket",
  "category": "Clothing",
  "price": 25,
  "was": 90,
  "condition": "Good",
  "size": "M",
  "brand": "Levi's",
  "added": "2026-12-01",
  "description": "Light fade, no tears. Measures 58 cm long.",
  "photos": ["images/thrift/levis-jacket-1.jpg", "images/thrift/levis-jacket-2.jpg"],
  "sold": false
}
```

- `id` must be unique (small letters, digits, dashes). `was` (the original price) is optional and shows a discount badge.
- `condition` is `Like new`, `Good` or `Fair`. `size` and `brand` are optional. `added` (a date) decides "Newest first".
- Put photos in `images/thrift/` (JPEG, around 1000 px wide is plenty) and list up to 8 in `photos`. With no photo, the shop shows a tidy coloured tile with an icon.
- When something sells, set `"sold": true` (do not delete it right away if you want shoppers to see it went). Delete the entry later to tidy up.
- `shop` at the top sets the name, tagline, WhatsApp number, PayNow number and the collection note shown at checkout. `categories` sets the category buttons.

**Managing the thrift stock on a page (recommended)**: open `thrift-admin.html` and sign in with the same owner login as
`products.html`. One-time set-up: in Supabase, open **SQL Editor → New query**, paste in `supabase-thrift.sql` and press **Run**;
then press *Copy the items from thrift.json* on the page. After that you never edit `thrift.json` by hand.
- **Add / edit** items with up to 8 photos (made smaller before upload, first is the cover; reorder or remove them), price,
  original price, condition, size, brand and description.
- **Status**: *Available*, *Reserved* (shows as Reserved in the shop and cannot be added to a bag) or *Sold*. **Sold** records what it
  sold for, the date and who bought it. **Relist** brings a sold item back. Untick *Show in the shop* to hide an item but keep your records.
- **Inventory and profit** (private, shoppers never see these): what you paid, where you got it, notes. The top of the page
  shows items available and their value at asking price, reserved, sold and money taken, **profit** on sold items that have a cost,
  money tied up in unsold stock, and the average days to sell. Items unsold for 60+ days get a flag so you know when to cut the price.
- **Search and filter** by status, sort by age or price, **Export CSV** (including private columns) for a spreadsheet, and **Download
  backup** to save the shop's items as `thrift.json` (the shop falls back to that file if the database is unreachable).
- The public shop reads items through a database function that returns only the public fields, so cost, source, notes and buyer
  never reach shoppers. Photos are stored in the same `product-files` bucket under `thrift/<item id>/`.
- The shop only updates when *you* mark things; there is no automatic sold-marking when an order is sent on WhatsApp.

**Inspect in 3D**: every item card (in the 3D shop and in the list) has a *🔍 Inspect in 3D* button. It opens a full-screen viewer with the item on a turntable, using the same model and settings as the shelf but in high detail, with its photos wrapped on. Drag to turn it (one finger or the mouse), pinch or scroll to zoom, double-tap or double-click to reset; arrow keys turn it, `+` and `-` zoom, `0` resets. Buttons give *Spin*, *Front*, *Side*, *Back*, *Top*, zoom in/out and *Reset*. The panel shows the name, price, condition, size and real dimensions in cm, with *Add to bag* (it confirms inside the viewer), *Photos and details* and *Close*. Sold and reserved items can be inspected but not added. Share a link straight into the viewer with `thrift.html?inspect=ITEM-ID`.

**3D models**: every item is a 3D model on the shelf, and each one can be adjusted in `thrift-admin.html` (the *3D model* section of the item editor, with a live preview you can turn with your finger or mouse). Items with no model of their own get a suggested one from their category or name (a vase for Home, a book for Books, folded clothes for Clothing…).
- **Shape**: ready-made starting points (hardcover and paperback books, box, board game, shoe box, tablet or frame, phone, speaker, earbuds case, mug, vase, bottle, jar, lamp shade, bowl, plate, ball, soft toy, cushion, folded clothes, tote bag) over five shape families: *block*, *round* (mug, vase, bottle, lamp), *sphere*, *book* and *soft* (bags, cushions, clothes), or your own `.glb` file (up to 8 MB).
- **Size and placement**: real width, height and depth in cm; how much of the shelf space it uses; turn, tilt and lean; slide it left/right, up/down and forward/back. Items are drawn in real relative size (a lamp shade next to a mug looks right), never smaller than they can be clicked.
- **Shape details**: rounded corners, top width and depth (taper), twist and puffiness for blocks and soft items; bottom and top width, belly, neck narrowing and height, flared rim, foot, open-top hollow with wall thickness for round items; cover thickness, pages and spine for books.
- **Material and extras**: colour, roughness, metallic, opacity (glass); a handle, a lid with knob, and a stand underneath.
- **Photo mapping**: choose which of the item's photos to use and how it goes on (front only, wrapped once round, front and back, two different photos for front and back, or tiled), fit (fill, show all, stretch), stretch across and up, slide, rotate, flip, repeat, turn it round the object, how far round, and which faces of a box get it. **Photo colour**: brightness, contrast, colour strength, hue shift, tint, background and opacity.
- Settings are saved in the item's `model` (database column added by `supabase-thrift.sql`, so run it again once after updating; it is safe to re-run) and in the `thrift.json` backup. The model code is `thrift-model.js`, shared by the shop and the editor so they always match.

The file-based way (below) still works as a fallback, and is used until the database has items.

The five items in `thrift.json` are **samples**; replace them before going live. Share a single item with `thrift.html?item=ITEM-ID`. Photos are only downloaded for shelves near the shopper, so a big shop stays quick; keep each photo around 1000 px wide.

## Checking the shop

After changing the layout (moving a table, shelf or the counter), run the built-in check. It opens the shop in a
headless browser with no internet, then tests that every snack, every bundle tray and the starting spot can be walked
to without a big detour, that the floor is one connected space, and that the opening view stays inside a drawing budget
(draw calls) so phones stay smooth. It exits with an error and says what is wrong if something fails.

```bash
npm install playwright          # once
npx playwright install chromium # once
node tools/check-shop.mjs       # add --verbose for every route
```

The shop page also takes `?debug` in its address, which exposes its internals on `window.__dbg` (that is what the check uses).

## Speed

The shop is built to stay smooth on phones: all price tags are drawn from one shared picture and in one go, plain shelf
and wall boxes are merged, each pack is drawn in as few steps as its materials allow (a typical opening view is about
220 draw calls, down from about 550), the page lowers its drawing resolution by itself if frames run slow and raises it
again when there is room, and the 3D library is hosted in `vendor/`.

## Try it on your computer

```bash
python -m http.server 8000
```

Then open <http://localhost:8000/>. (Double-clicking the page also works, but
then it shows the backup product list stored inside the page rather than
reading `products.json`.)

## What customers can do

- **Walk**: `W A S D` or the arrow keys on a computer (Shift to go faster), the
  round pad on a phone. Drag to look around. Click or tap the floor, or the
  mini map, to walk to that spot.
- **Pick**: click a snack to see its price and add it to the cart.
- **Inspect**: from a snack's card, open it on its own and drag to turn the pack around; scroll or pinch to zoom.
- **Remembered details and cues**: the name and delivery address are remembered on the shopper's own device (untick the box at checkout to forget them), and adding to the cart gives a soft sound and a short buzz on phones (switch it off in Help).
- **Badges**: set *Badge* (New or Popular) on a product in `products.html` (or `"badge": "new"` / `"popular"` inside the product's `"model"` in `products.json`) and a small tag shows next to its name in the list and on its card.
- **Bundles**: ready-made boxes on a table in the middle of the front of the shop (one row of trays facing the entrance). If the table is full, the rest go on two-tray, eye-level shelves on the left wall by the entrance. Add, edit, reorder or hide them on `products.html` (Bundles section; pick snacks, set a price, and it shows the saving). One-time set-up: run `supabase-bundles.sql` in the Supabase SQL Editor. Until that table exists the shop uses the `bundles` list in `products.json`. A bundle may use the same snack more than once (e.g. 2 × Mamee noodles); it then needs that many in stock per box. The shelf boards are slanted to face a shopper, so the top tray is easy to see. Inspect a bundle and its snacks ride glowing rings spinning round a bright core; tap a snack's name to spotlight it. A bundle takes one of each of its snacks from the stock, shared with the same snacks bought on their own.
- **Cashier**: an original low-poly shopkeeper stands behind the checkout counter. She breathes, glances at you when you are near and waves when you come close; clicking her opens the cart. To use your own character instead, put a `.glb` in the repository (for example `images/cashier.glb`) and set `"cashier_model": "images/cashier.glb"` under `"shop"` in `products.json`. It is scaled to 1.6 m, stood on the floor behind the counter and faces the shop (glTF +Z front). Only use a model you made or have the right to show on a public site; the game's own Firefly model is HoYoverse's and is not included.
- **Pay**: at checkout, scan the PayNow QR for the exact total, tick “I’ve paid”, then send the order on WhatsApp — the shop matches the payment by the order reference. You can also download the QR code to pay later.
- **After-hours mood**: dark aisles with warm light over each shelf, so the snacks stand out.
- **Browse**: the list has every snack with search and categories. *Add* puts
  it in the cart; *Find* walks the customer to the right shelf.
- **Checkout**: shows the order and sends it to you as a ready-written
  WhatsApp message or email. No payment is taken on the page.
- A link ending in `?product=<id>` (for example `?product=pringles-sco`) opens
  the shop and walks straight to that snack.

If a device cannot show 3D, the shop still works as a plain list with cart and
checkout.

## Changing the shop

Edit `products.json`, then run:

```bash
python sync-products.py
```

- **Receiving orders**: in `"shop"`, put your WhatsApp number with country
  code (e.g. `"6591234567"`) in `"whatsapp"` and/or your address in `"email"`.
  While both are empty the shop is a demo: checkout only offers "Copy order".
- **Shop name**: `"shop"` → `"name"`. It appears in the top bar, on the sign
  on the back wall and in order messages.
- **Products**: each has an `id` (unique, never change it), `name`,
  `category`, `price_sgd`, `pack` and a `model` (size and colour of the pack).
  The pack shape (bag, box, bar, roll, hex, carton, can, tube, cup, bottle) is worked out from
  the `pack` text; add `"shape"` to `model` to choose it yourself.
- **Photos**: set `texture.image_url` to a pack photo. Without one, the shop
  draws the pack from the product's name and colour.
- **Shelves**: like a supermarket, every product has one space on a shelf
  with its packs queued up behind the front one, and each category has its
  own stretch of shelf with a sign. The shop is sized to what you sell: it
  starts small and grows longer shelves, then extra aisles, as you add
  products. Categories are placed in the order of `"categories"` where
  they fit.
- **Other shoppers**: with the Supabase database connected, customers see
  each other as little figures walking around, and as dots on the map. Only
  a position, an optional nickname and a colour are shared — never the cart.
  Each customer can switch it off from the people button in the top bar; set
  `"multiplayer": false` under `"shop"` to turn it off for everyone.
- **Pack size and texture tools (products.html)**: sizes have sliders; round packs (can, bottle, tube, cup) are set by *diameter* and *height*, a roll by *length* and *diameter*. For round packs choose how the label wraps (the same art on front and back, one continuous label once all the way round, or front only) and turn it around the pack with a slider. *Edit picture / design a label* opens a built-in editor: rotate, flip, a drag-to-crop tool (free or locked to a shape, with undo) and zoom to the pack's printable area, brightness / contrast / colour, make a white background see-through, and add up to four lines of text. Saved as `texture.wrap` (`once` / `front`) and `texture.rotate` (degrees) in the product.
- **Products page (Supabase)**: open `products.html` and sign in with the
  owner login.
  - The first time, press **Copy the products from products.json**. From
    then on the shop reads its products from the database and
    `products.json` is only the fallback (use **Download backup** now and
    then, upload the file and run `python sync-products.py`).
  - **Add a product**: name, price, pack, shelf, starting stock, pack shape
    (bag, box, bar, sweet roll, hexagonal tub, drink packet, can, bottle, tube, cup), size and colour.
  - **Photo of the pack front**: uploaded to the database's file storage and
    shown on the 3D pack. Tick "the photo is the flat artwork" to wrap it
    across the whole front.
  - **3D model**: upload a `.glb` file (up to 8 MB, no Draco compression) to
    replace the built-in shape for that product. It is sized to the width,
    height and depth you enter; it should stand upright (+Y) and face
    forward (+Z). Keep it low-poly — every pack on the shelf is a copy.
  - Untick **On sale** to hide a product without losing it.
- **Live stock (Supabase)**: with `"supabase_url"` and `"supabase_key"`
  set under `"shop"` in `products.json`, stock lives in the shop's Supabase
  database instead of a file.
  - Open `inventory.html` and sign in. **Save to the shop** changes the
    stock for customers within 20 seconds — list, cart and shelves update
    without a reload.
  - When a customer presses Checkout their snacks are set aside while they
    pay (30 minutes), so two customers cannot both get the last pack. If
    they never send the order, the snacks go back on sale by themselves.
  - **Phone notification**: run `supabase-order-notify.sql` once (already applied to the live database). When a customer presses send, a database trigger pushes the reference, total, items and whether they ticked "I've paid" to a private topic on ntfy.sh (no address or phone number). Install the ntfy app and subscribe to the topic; read its name with `select decrypted_secret from vault.decrypted_secrets where name = 'ntfy_topic';`. The thrift checkout has the same PayNow step as the snack shop: a QR for the exact total with an order reference (`PLC-…`), a **Download QR code** button (PNG), a copy-number button and an “I’ve paid” tick; the reference and the tick are in the order message and in the notification (“customer says PAID”). Thrift orders (which only go out as a WhatsApp message) notify through a small function, `thrift_order_notice`, that `thrift.html` calls when a customer presses Send or Copy; it reads names and prices from `thrift_items`, sends no personal details, ignores the same bag within 10 minutes and allows 20 notices an hour. It needs the thrift items to be in Supabase (not just `thrift.json`). The topic name is the only secret, so keep it private and do not commit it. The notification fires when an order becomes *sent*, and again if the customer ticks paid afterwards. If ntfy is unreachable the order still goes through.
  - A sent order appears under *Orders waiting for you* and stays set
    aside until you press **Paid — take off stock** or **Release**.
  - The key in `products.json` is the public "publishable" key and is safe
    to show. Never put a "secret" or "service_role" key in this repository.
  - `inventory.json` is the fallback when the database cannot be reached:
    use **Download backup** on the stock page now and then and upload it.
  - Remove the two settings and the shop goes back to the file-only way
    described next.
- **Stock by file**: open `inventory.html` to change how many of each snack you
  have. Download the updated `inventory.json` from that page and upload it
  to the site (or send it to be pushed); the shop reads it when the page
  loads, and again when a customer presses Checkout.
  - A product at `0` shows as “Out of stock”: it cannot be added to the
    cart and its shelf space is empty apart from a grey tag.
  - Customers cannot put more of a snack in the cart than you have. When
    few are left the shop says “Only N left” and the shelf shows just those
    packs (the level is `low_stock_at` in `inventory.json`, set on the
    stock page).
  - In file mode **stock does not go down by itself**. When an
    order arrives, open `inventory.html` → *Record an order*, paste the
    order message, and upload the new file. Until then the shop still
    offers those packs, so two customers can order the last one.
  - A product with no entry in `inventory.json` is sold without a limit.
    `python sync-products.py` lists these and checks the file for mistakes.
- **PayNow**: `"shop"` → `"paynow"` is your PayNow mobile number (8 digits
  or with `+65`) or company UEN. Every order gets a reference (`VSS-…`)
  that is in both the QR code and the order message.

Prices in the list are starting points; each product's `reference.note` says
whether it came from a store listing or is an estimate. Set your own prices
before selling.

## Packing and delivery (`delivery.html`)

Sign in with the same owner login as `inventory.html`. Every order moves through five stages: **Check payment → To pack → Ready to go → Out for delivery → Delivered**.

- **Check payment** shows orders customers have sent. *Paid, take off stock* does the same as the button on the stock page, so use either one.
- **To pack** has a tick-box per item, and a pick list on top adds up everything still to be taken off the shelf.
- **Paste WhatsApp order**: addresses only ever arrive in the customer's WhatsApp message, never in the database by themselves. Paste the whole message and the page finds the order by its reference and fills in name, address and note. Orders it does not know (thrift orders, or ones agreed in a chat) are added by hand; stock is not changed for those.
- *Copy update* copies a short "packed / on its way / delivered" message for the customer's chat; *Map* opens the address in Google Maps.
- Names, addresses and notes are erased 7 days after delivery, the next time the page is opened. The table (`supabase-delivery.sql`, already applied to the live database) can only be read by the shop owner.

## Door posters

The two door gods on the shop door are `images/door-god-left.jpg` and `images/door-god-right.jpg` (left and right as you face the door from inside the shop). To change them, replace the files with pictures of the same tall shape.

## Picture of the week and the cashier (`gallery-admin.html`)

A framed "Picture of the week" hangs on the side wall just before the checkout counter in the 3D shop (click it to see it large). The pictures and the cashier model live in the database, and the owner page `gallery-admin.html` manages them. Sign in with the same owner login as `products.html`.

- **Pictures:** upload (resized to JPEG in your browser, location data removed), edit title/caption/credit, put one on the wall, take it off, delete. With nothing chosen the frame says "coming soon".
- **Customer pictures:** at in-store checkout a customer may attach a picture (with a tick-box confirming it is theirs and may be shown). It goes to a private inbox bucket and is **never shown until you approve it** on the "Waiting for your OK" list. You also get an ntfy message. Limits: 3 MB per picture, 5 per hour per visitor, 40 per hour overall. "Tidy up" deletes inbox files that no row refers to (for example when a customer's upload succeeded but the submit did not).
- **Cashier:** upload a `.glb` (up to 8 MB), set how far to turn it and its height, preview it, then "Use this one". Pick "built-in" to go back to the original cashier. Only upload models you have the right to use.
- **One-time setup:** run `supabase-gallery.sql` in the Supabase SQL editor. It has already been applied to the live project. If you ever see the "one-time setup" banner on the page, the tables are missing.
- **Anime-style cashier:** a cashier model with an MMD-style skeleton (bones named 右腕, 右ひじ ...) is drawn with a soft toon shader, outline and rim light, and waves when a customer comes close; other models are shown as they are. `tools/pmx2glb.py MODEL.pmx OUT.glb` converts an MMD `.pmx` model (with skeleton) to `.glb`. Check the model's licence first: many forbid re-distribution, and uploading it here makes it public.
- The `potw_pictures` and `cashier_models` tables are readable only by the owner; the shop reads the current choice through the `wall_config()` function.

## Quantum spectra (`quantum.html`)

A separate page, linked from nowhere in the shop, that computes the UV absorption spectrum of a small molecule **entirely in the visitor's browser** (a Web Worker; nothing is uploaded, no server).

- `quantum.html` is the page: pick an example, paste XYZ, upload `.xyz/.mol/.sdf/.pdb`, or look up a name on PubChem; then Run. It shows the states table, a spectrum plot (line width, line shape, manual energy shift) and CSV/PNG downloads.
- `qchem-engine.js` is the program: Hartree–Fock plus CIS (Tamm–Dancoff) singlet states, with oscillator strengths. It also runs in Node.
- `qchem-basis.js` holds STO-3G, 3-21G, 6-31G and 6-31G* for H to Ar. It is generated by `tools/make-qchem-basis.py` from PySCF's basis library.
- `qchem-examples.js` holds the example geometries, generated by `tools/make-qchem-examples.py` (needs RDKit).
- `qchem-edit.js` is the molecule editor's logic (bond orders, change element, add or delete atoms, fix hydrogens, a rough force-field clean-up); `qchem-colour.js` turns the computed spectrum into an appearance colour (CIE 1931 colour matching, sRGB). Both are plain functions that also run in Node.
- `tools/check-qchem-edit.js` tests the editor (methane, ethane, ethylene, acetylene, C→N giving pyridine, delete, errors) and the colour calculation.
- `tools/check-qchem.js` re-checks the engine against stored PySCF reference numbers (`node tools/check-qchem.js`).

The editor's clean-up is approximate (about 0.03 Å in bond lengths); an edited pyridine came within 0.7 mEh of the RDKit pyridine, but one excited state moved 0.3 eV between the two geometries. The colour card is honest rather than impressive: because CIS puts bands too far into the UV, small coloured molecules (p-benzoquinone, p-nitroaniline, azulene, included as examples) come out colourless, and the page says so.

The page defaults to a calibrated energy correction (a straight line per basis set, fitted by `tools/calibrate-qchem.js` to 11 measured bands from the literature, quoted from memory and not re-checked; leave-one-out error about 0.7 eV; results in `qchem-calib.js`) and a fixed 0.40 eV line width. All four basis sets are calibrated (the raw benchmark states are kept in `tools/qchem-benchmark.json`, so the fit can be re-run with `node tools/calibrate-qchem.js --no-compute`).

The colour card assumes a neat liquid by default: concentration = 1000 × density ÷ molar mass (for example 9.92 M for a compound of 114.16 g/mol at 1.13 g/mL), seen through a layer you choose (1 mm, 1 cm or 10 cm). The densities of the examples are approximate values from memory and can be edited on the page; some examples are really gases or solids. The colour always uses Gaussian lines, because the far wings of a Lorentzian would wrongly absorb visible light in a neat liquid.

Honest limits: it was compared against PySCF (agreement about 1e-5 eV in the excitation energies and 1e-8 Eh in the energies, for water, formaldehyde, ethylene, butadiene, acetone, benzene, naphthalene), but CIS itself overestimates absorption energies, by 0.5 to 1.6 eV for the seven bands compared with experiment. Treat it as showing band shape, which states are bright, and trends. Vacuum only, closed-shell, at most 120 basis functions. The page must be served over http(s); Workers do not start from `file://`. The PubChem lookup was not tested from this build environment (no outside network).

## Putting it online

Upload the files to any web host. On GitHub: repository **Settings →
Pages → Deploy from a branch**, pick the branch and the `/ (root)` folder.

The 3D library (three.js) is loaded from a public CDN, so customers need an
internet connection.

## Oxidation and oligomerisation (quantum.html, section 4)

Computes the spectra of thiophene or 3-methoxythiophene as monomer, dimer and trimer, each neutral, as a radical cation and as a dication, and mixes them (Beer-Lambert, chosen mole fractions) into the neat liquid to give the colour for a chosen layer thickness (default 1 mm, a pipette tip).

- Engine: odd electron counts run unrestricted HF plus unrestricted CIS (`runOpen` in `qchem-engine.js`, checked against PySCF); frozen core is used for these runs. Geometries of the species are in `qchem-species.js` (generated by `tools/make-qchem-species.py`, RDKit).
- It shows what each species looks like. It does not model kinetics, so the amounts are chosen by the user.
- Limits: ions use the neutral geometry (no quinoidal relaxation); radical-cation results are spin-contaminated (see the S^2 column); only neutrals are calibrated; STO-3G trimer cations take about half a minute or more; the thiophene oligomer trend (calibrated 233/283/311 nm vs measured about 231/302/355 nm, quoted from memory) shows the red shift is underestimated.
