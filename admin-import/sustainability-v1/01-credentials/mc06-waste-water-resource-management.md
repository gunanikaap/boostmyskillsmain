# Admin form: New Micro Credential 06 of 10 — Waste, Water and Resource Management

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Workplace Skills |
| Title *(required, max 200)* | Waste, Water and Resource Management |
| Code *(required, max 32)* | BMS-RWR-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-waste-water-resource-management |
| Summary *(required, max 5000)* | see below (603 chars) |

### Title
```
Waste, Water and Resource Management
```

### Code
```
BMS-RWR-101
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
sample-waste-water-resource-management
```

### Summary
```
Most workplaces manage waste by buying more bins, and manage water by hoping nothing leaks. This micro credential takes a different route. You will map what actually comes into your workplace and what leaves it, learn why prevention beats recycling, and see why contamination — not enthusiasm — is the thing that decides whether segregation works. You will look at practical water measures, including the slow leaks that quietly cost more than every tap in the building, and you will finish by turning all of it into named responsibilities and indicators that survive after the launch poster comes down.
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
