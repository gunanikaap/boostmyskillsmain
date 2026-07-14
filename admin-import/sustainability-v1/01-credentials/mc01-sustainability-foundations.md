# Admin form: New Micro Credential 01 of 10 — Sustainability Foundations

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Workplace Skills |
| Title *(required, max 200)* | Sustainability Foundations |
| Code *(required, max 32)* | BMS-SUS-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-sustainability-foundations |
| Summary *(required, max 5000)* | see below (468 chars) |

### Title
```
Sustainability Foundations
```

### Code
```
BMS-SUS-101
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
sample-sustainability-foundations
```

### Summary
```
Sustainability is often described in broad terms, which can make it hard to act on at work. This micro credential turns the idea into something practical. You will look at the environmental, social and economic sides of sustainability, see how they pull against each other, and learn to spot the issues that genuinely matter for your own organisation. You will finish by turning a broad ambition into one specific, measurable action you could actually start next week.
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
