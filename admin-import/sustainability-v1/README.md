# Admin dashboard input sheets — Sustainability Catalogue v1

Everything you need to create **2 Projects, 10 Micro Credentials and 4 Micro Programmes**
by hand through the Admin dashboard. One file per entity, each holding the exact value for
every field on that form, in copy-paste blocks.

```
00-projects/     2 sheets   -> /admin/projects/new
01-credentials/ 10 sheets   -> /admin/credentials/new
02-programmes/   4 sheets   -> /admin/programmes/new
```

---

## Read this first — what the dashboard can and cannot create

The Admin forms only accept **catalogue-level metadata**. This is the complete set of
inputs that exist today:

| Form | Fields |
|---|---|
| **Project** | title *(req)*, slug, organisation, summary |
| **Credential** | project *(select, req)*, title *(req, ≤200)*, code *(req, ≤32)*, organisation *(req, ≤200)*, author *(req, ≤200)*, summary *(req, ≤5000)*, slug *(≤120)* |
| **Programme** | title *(req)*, code, organisation *(req)*, summary *(req)*, slug, credentials *(checkboxes, ≥1 req)* |
| **Banner** | on the edit page — JPEG / PNG / WEBP only, ≤ 2 MB, optional |

**There is no form field for any of this:**

- Sections, Subsections, Units — the native builder is Day 7 and has not been built
- Reading content, workplace scenarios, MCQ questions and answers
- Learning outcomes, estimated duration, tags

So a course created purely through the dashboard is a **catalogue entry with no learning
content**. It will show on `/courses` with a working detail page, but a learner cannot play
it, there is no assessment, and no certificate can be earned from it — the Day 5 certificate
rule fails closed with `no_assessment_data` when a credential has no MCQ unit.

If you want the full courses — 3 sections, 6 units, ~2,900 words of reading each, and a
5-question assessment — that content cannot be entered through these forms. It lives in
`data/sample-content/sustainability-v1/` and loads with:

```bash
npm run seed:all              # base content (NOTE: this truncates the content tables)
npm run seed:sample-content   # the 10 credentials + 4 programmes, in full
npm run verify:sample-content
```

Use these sheets when you specifically want to exercise the **Admin create/publish flow**.
Use the seed when you want **working, playable courses**.

---

## Order matters

Do them in this order, because each step depends on the previous one:

1. **Projects** (`00-projects/`) — the Credential form has a **Project** dropdown, so the
   projects must exist first.
2. **Credentials** (`01-credentials/`) — the Programme form lists credentials as
   **checkboxes**, so they must exist before you can tick them.
3. **Programmes** (`02-programmes/`).

## Publishing

Everything is created **draft + hidden** — that is the Admin default and these sheets do not
change it. After saving each item, open it and press **Publish**.

Publish readiness is enforced server-side:

- **Credential** needs title, slug, organisation, summary, code
- **Programme** needs title, slug, organisation, summary **and ≥ 1 linked credential**

**Publish the Projects too.** Ancestor visibility means a published credential under a
draft or hidden project stays invisible on `/courses`. If your courses do not appear, an
unpublished parent project is the first thing to check.

## Slugs

Every sheet gives an explicit slug. You can leave the slug blank and it will be generated
from the title and de-duplicated automatically — but then the slugs will not match the ones
in these sheets or in the seeded pack.

## Banners

Optional. Upload on the edit page after saving; JPEG, PNG or WEBP, max 2 MB. **SVG and GIF
are rejected.** No banner images are shipped in this folder — leave it empty and a safe
placeholder renders (a tinted block, not a broken image).

## Ordering inside a programme

The programme page shows its credentials in the order the link positions were assigned. The
checkbox form has no drag-to-reorder control (also Day 7), so tick them in the order each
sheet lists and check the result on `/programs/<slug>` afterwards.

---

## The 14 items

| Sheet | Code | Title | Parent project |
|---|---|---|---|
| `01-credentials/mc01-…` | BMS-SUS-101 | Sustainability Foundations | Sustainable Workplace Skills |
| `01-credentials/mc02-…` | BMS-CLI-101 | Climate Literacy and Carbon Basics | Sustainable Workplace Skills |
| `01-credentials/mc03-…` | BMS-CIR-101 | Circular Economy in Practice | Sustainable Business Transformation |
| `01-credentials/mc04-…` | BMS-SCM-101 | Sustainable Procurement and Supply Chains | Sustainable Business Transformation |
| `01-credentials/mc05-…` | BMS-ENE-101 | Energy Efficiency at Work | Sustainable Workplace Skills |
| `01-credentials/mc06-…` | BMS-RWR-101 | Waste, Water and Resource Management | Sustainable Workplace Skills |
| `01-credentials/mc07-…` | BMS-ESG-101 | ESG Data and Responsible Reporting | Sustainable Business Transformation |
| `01-credentials/mc08-…` | BMS-GDT-101 | Green Digital Practices | Sustainable Workplace Skills |
| `01-credentials/mc09-…` | BMS-SPM-101 | Sustainable Project Management | Sustainable Business Transformation |
| `01-credentials/mc10-…` | BMS-BCG-101 | Behaviour Change and Green Communication | Sustainable Business Transformation |

| Sheet | Code | Title | Credentials to tick |
|---|---|---|---|
| `02-programmes/mp01-…` | BMS-GWE-201 | Green Workplace Essentials | SUS, CLI, ENE, RWR |
| `02-programmes/mp02-…` | BMS-CBO-201 | Circular Business Operations | SUS, CIR, SCM, RWR |
| `02-programmes/mp03-…` | BMS-EST-201 | ESG and Sustainable Transformation | CLI, ESG, SPM, BCG |
| `02-programmes/mp04-…` | BMS-DSA-201 | Digital Sustainability in Practice | SUS, ENE, GDT, SPM, BCG |
