# Admin form: New Micro Credential 02 of 10 — Climate Literacy and Carbon Basics

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Workplace Skills |
| Title *(required, max 200)* | Climate Literacy and Carbon Basics |
| Code *(required, max 32)* | BMS-CLI-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-climate-literacy-carbon-basics |
| Summary *(required, max 5000)* | see below (631 chars) |

### Title
```
Climate Literacy and Carbon Basics
```

### Code
```
BMS-CLI-101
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
sample-climate-literacy-carbon-basics
```

### Summary
```
Carbon is discussed constantly at work and understood rather less often. This micro credential gives you the vocabulary and the judgement to take part properly. You will separate weather from climate, see what the greenhouse effect actually does, learn where an organisation's emissions come from, and understand how any carbon figure is built. You will then apply a reduction hierarchy to a workplace scenario with genuinely competing priorities. This builds literacy, not an audit-grade emissions inventory: it will help you read a carbon report and ask good questions, but it is not professional carbon-accounting certification.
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
