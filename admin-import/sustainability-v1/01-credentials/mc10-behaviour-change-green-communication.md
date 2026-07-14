# Admin form: New Micro Credential 10 of 10 — Behaviour Change and Green Communication

Go to **/admin/credentials/new** and enter these values.
The parent Project must already exist (see `00-projects/`).

| Form field | Value |
|---|---|
| Project *(select, required)* | Sustainable Business Transformation |
| Title *(required, max 200)* | Behaviour Change and Green Communication |
| Code *(required, max 32)* | BMS-BCG-101 |
| Organisation *(required, max 200)* | BoostMySkills |
| Author *(required, max 200)* | BoostMySkills Learning Team |
| Slug *(optional, max 120)* | sample-behaviour-change-green-communication |
| Summary *(required, max 5000)* | see below (609 chars) |

### Title
```
Behaviour Change and Green Communication
```

### Code
```
BMS-BCG-101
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
sample-behaviour-change-green-communication
```

### Summary
```
Most sustainability plans fail at the last step, where a good idea has to become something people actually do. This micro credential looks at why explaining harder rarely works, and what does. You will learn to diagnose whether a behaviour is blocked by capability, opportunity or motivation before you design anything, use transparent tools such as prompts, defaults and feedback, and communicate claims plainly without drifting into greenwashing. Every technique here is one you could explain openly to the people it affects. Manipulation is not taught, and the course is explicit about where the line sits.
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
