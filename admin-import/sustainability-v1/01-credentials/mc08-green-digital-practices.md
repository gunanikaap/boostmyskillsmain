# Admin form: New Micro Credential 08 of 10 — Green Digital Practices

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Workplace Skills |
| Title *(required, max 200)* | Green Digital Practices |
| Code *(required, max 32)* | BMS-GDT-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-green-digital-practices |
| Summary *(required, max 5000)* | see below (639 chars) |

### Title
```
Green Digital Practices
```

### Code
```
BMS-GDT-101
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
sample-green-digital-practices
```

### Summary
```
Digital work feels weightless, but it runs on physical equipment that has to be made, powered and eventually disposed of. This micro credential shows where the impact of digital work actually sits — and for most office workers that is the manufacture of devices, not the electricity used to run them. You will learn why device longevity matters more than tidying your inbox, how to reduce genuine waste in data, storage and meetings without overstating the benefit, and how to be sceptical of neat-sounding figures such as the carbon cost of a single email. You will finish with a small set of indicators you could honestly obtain at work.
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
