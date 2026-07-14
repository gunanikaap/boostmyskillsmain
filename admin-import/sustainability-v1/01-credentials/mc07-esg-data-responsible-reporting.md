# Admin form: New Micro Credential 07 of 10 — ESG Data and Responsible Reporting

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Business Transformation |
| Title *(required, max 200)* | ESG Data and Responsible Reporting |
| Code *(required, max 32)* | BMS-ESG-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-esg-data-responsible-reporting |
| Summary *(required, max 5000)* | see below (739 chars) |

### Title
```
ESG Data and Responsible Reporting
```

### Code
```
BMS-ESG-101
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
sample-esg-data-responsible-reporting
```

### Summary
```
Sustainability numbers travel a long way. A figure produced in a spreadsheet on a Tuesday can end up in a board pack, a customer questionnaire and a public statement, long after everyone has forgotten how it was calculated. This micro credential is about making numbers that survive that journey. You will learn what ESG information is for and where it falls short, how to give a metric a definition, a boundary, an owner, a method, evidence and a period, how to recognise the data-quality problems that quietly flatter a figure, and how to describe progress honestly when the honest answer is less impressive than the one people were hoping for. It builds data judgement; it does not tell you what your organisation is required to report.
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
