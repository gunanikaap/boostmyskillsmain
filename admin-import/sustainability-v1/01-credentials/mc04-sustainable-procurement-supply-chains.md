# Admin form: New Micro Credential 04 of 10 — Sustainable Procurement and Supply Chains

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Business Transformation |
| Title *(required, max 200)* | Sustainable Procurement and Supply Chains |
| Code *(required, max 32)* | BMS-SCM-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-sustainable-procurement-supply-chains |
| Summary *(required, max 5000)* | see below (543 chars) |

### Title
```
Sustainable Procurement and Supply Chains
```

### Code
```
BMS-SCM-101
```

### Organisation
```
BoostMySkills
```

### Author
```
BoostMySkills Learning Team
```

### Slug
```
sample-sustainable-procurement-supply-chains
```

### Summary
```
Most of what an organisation does to the world, it buys. This micro credential looks at purchasing as a sustainability decision rather than a paperwork exercise. You will follow the impacts of a purchase across its lifecycle, be honest about how far into a supply chain anyone can really see, and learn to set supplier criteria that are proportionate to the size and risk of the buy. You will compare purchase price with total cost of ownership, and finish with a scenario in which the sustainable answer and the cheap answer are not the same.
```

### Banner *(optional)*
Upload on the credential's edit page after saving. JPEG, PNG or WEBP only, max 2 MB.
Leave it empty and a safe placeholder renders — no broken image.

### After saving
Created as **draft + hidden**. Open the credential and press **Publish**.
Publish requires: title, slug, organisation, summary, code — all supplied above.

---

## Not settable from the Admin dashboard

These have **no form field** and cannot be entered here:

- Sections / Subsections / Units — the native builder is Day 7 and does not exist yet
- Reading content, the workplace scenario, MCQ questions and answers
- Learning outcomes, estimated duration, tags

So this form produces a **catalogue entry only**: it will appear on `/courses` with a
working detail page, but it has **no learning content and no assessment**, so it cannot
be played and no certificate can be earned from it.

For reference, this credential's intended learning content (4 outcomes, 3 sections,
6 units, 5 MCQ questions) is defined in
`data/sample-content/sustainability-v1/credentials/` and is loaded by
`npm run seed:sample-content`.
