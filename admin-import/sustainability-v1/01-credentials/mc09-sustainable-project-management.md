# Admin form: New Micro Credential 09 of 10 — Sustainable Project Management

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Business Transformation |
| Title *(required, max 200)* | Sustainable Project Management |
| Code *(required, max 32)* | BMS-SPM-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-sustainable-project-management |
| Summary *(required, max 5000)* | see below (563 chars) |

### Title
```
Sustainable Project Management
```

### Code
```
BMS-SPM-101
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
sample-sustainable-project-management
```

### Summary
```
Sustainability is usually added to a project as an aspiration, and aspirations are the first thing dropped when a project runs late. This micro credential shows you how to build sustainability into the machinery a project already has: the initiation document, the stakeholder list, the requirements, the risk and opportunity register, the procurement decisions, and the benefits that arrive long after the team has gone. The material is deliberately methodology-neutral, so it works whether your organisation plans in stages, delivers in iterations, or does both.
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
