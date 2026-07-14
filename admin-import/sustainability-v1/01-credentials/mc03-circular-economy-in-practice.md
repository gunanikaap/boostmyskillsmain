# Admin form: New Micro Credential 03 of 10 — Circular Economy in Practice

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Business Transformation |
| Title *(required, max 200)* | Circular Economy in Practice |
| Code *(required, max 32)* | BMS-CIR-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-circular-economy-in-practice |
| Summary *(required, max 5000)* | see below (625 chars) |

### Title
```
Circular Economy in Practice
```

### Code
```
BMS-CIR-101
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
sample-circular-economy-in-practice
```

### Summary
```
The circular economy is frequently reduced to recycling, which is the fastest way to miss the point of it. This micro credential puts the idea back in order. You will see why the take-make-waste model breaks down, learn where recycling actually sits in the hierarchy, and get precise about four words that are routinely confused at work: reuse, repair, refurbishment and remanufacture. You will look at the business and service models that make longer product life commercially sensible, and finish by working through a realistic equipment decision in which every party in the room has a reasonable and incompatible priority.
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
