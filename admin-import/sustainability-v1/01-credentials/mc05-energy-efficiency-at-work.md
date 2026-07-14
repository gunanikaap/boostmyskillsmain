# Admin form: New Micro Credential 05 of 10 — Energy Efficiency at Work

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Workplace Skills |
| Title *(required, max 200)* | Energy Efficiency at Work |
| Code *(required, max 32)* | BMS-ENE-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-energy-efficiency-at-work |
| Summary *(required, max 5000)* | see below (478 chars) |

### Title
```
Energy Efficiency at Work
```

### Code
```
BMS-ENE-101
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
sample-energy-efficiency-at-work
```

### Summary
```
Energy is one of the few sustainability topics where a workplace can see the result of its own decisions in its own numbers. This micro credential shows you how. You will learn to find the small number of systems that dominate your energy use, build a baseline from information you already hold, and choose actions that do not depend on anyone remembering. You will also learn to treat savings claims — a supplier's and your own — as things to be verified rather than announced.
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
