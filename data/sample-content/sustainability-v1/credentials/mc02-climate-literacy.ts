import type { CredentialDef } from "../types";
import { credentialId } from "../ids";

const C = 2;

export const MC02: CredentialDef = {
  id: credentialId(C),
  code: "BMS-CLI-101",
  slug: "sample-climate-literacy-carbon-basics",
  title: "Climate Literacy and Carbon Basics",
  subtitle: "by BoostMySkills",
  projectSlug: "sample-sustainable-workplace-skills",
  position: 2,
  durationMinutes: 80,
  durationText: "About 80 minutes",
  tags: ["climate", "carbon", "greenhouse-gases", "emissions"],
  overview:
    "Carbon is discussed constantly at work and understood rather less often. This micro credential gives you the vocabulary and the judgement to take part properly. You will separate weather from climate, see what the greenhouse effect actually does, learn where an organisation's emissions come from, and understand how any carbon figure is built. You will then apply a reduction hierarchy to a workplace scenario with genuinely competing priorities. This builds literacy, not an audit-grade emissions inventory: it will help you read a carbon report and ask good questions, but it is not professional carbon-accounting certification.",
  targetAudience:
    "Employees, team leaders, office and facilities staff, and SME teams who have to discuss carbon at work and want to understand the basics honestly rather than repeat slogans.",
  prerequisites:
    "None. Sustainability Foundations is a useful companion but is not required.",
  learningOutcomes: [
    "Distinguish weather, climate, climate variability and long-term climate change.",
    "Explain the basic role of greenhouse gases without overstating certainty.",
    "Recognise common direct, purchased-energy and value-chain emission sources.",
    "Apply a reduction hierarchy to a simple workplace carbon scenario.",
  ],
  sections: [
    {
      slug: "sample-cli-101-sec-1",
      title: "Understand climate and emissions",
      subsections: [
        {
          slug: "sample-cli-101-sec-1-sub-1",
          title: "Climate basics and emission sources",
          units: [
            {
              kind: "reading",
              slug: "sample-cli-101-u-1-1",
              title: "Climate, weather, and the greenhouse effect",
              readingTitle: "Climate, weather, and the greenhouse effect",
              html: [
                "<h2>Climate, weather, and the greenhouse effect</h2>",
                "<p>Most workplace confusion about climate starts with one word being used for two different things. Weather is what the atmosphere is doing over hours or days: the shower this afternoon, the cold snap next week. Climate is the pattern that weather forms over decades: the range of conditions a place normally has, and how often extremes turn up.</p>",
                "<p>Because the two get mixed together, a cold fortnight is offered as evidence against climate change and a hot one as proof of it. Neither works: a single stretch of weather tells you very little about a decades-long pattern, just as one slow month tells you little about whether a company is growing.</p>",
                "<h3>Variability and change</h3>",
                "<p>Climate is not steady even without human influence. Ocean cycles, volcanic eruptions and natural swings make some years warmer, wetter or stormier than others. That is <strong>variability</strong>: movement around an average. <strong>Long-term change</strong> is different. It is a shift in the average itself, and in the range around it, sustained over decades. Variability continues either way, which is why cold years still happen in a warming world. The two are easy to confuse, and separating them is the first real skill of climate literacy.</p>",
                "<h3>What greenhouse gases do</h3>",
                "<p>Energy arrives from the sun, warms the surface, and is radiated back outwards as heat. Certain gases in the atmosphere absorb part of that outgoing heat and send some of it back down, keeping the surface warmer than it would otherwise be. It is a natural process, and a necessary one: without it the planet would be far colder. The problem is not that the effect exists but that human activity has strengthened it, mainly by burning fossil fuels, and also through some industrial processes, agriculture and clearing land.</p>",
                "<ul>",
                "<li><strong>Carbon dioxide</strong> — the largest contributor from human activity, and very long-lived once released.</li>",
                "<li><strong>Methane</strong> — shorter-lived, but far stronger while it lasts.</li>",
                "<li><strong>Nitrous oxide</strong> — linked to fertiliser use and some combustion.</li>",
                "<li><strong>Fluorinated gases</strong> — used in refrigeration and cooling, small in volume but powerful.</li>",
                "</ul>",
                "<p>Because these gases differ in strength and lifetime, they are converted to a common unit, carbon dioxide equivalent, so they can be added together. That is why a carbon figure is not only about carbon.</p>",
                "<h3>Being honest about certainty</h3>",
                "<p>The Intergovernmental Panel on Climate Change, or IPCC, is the body that assesses the published science and summarises where the evidence stands. Two things can be true at once. The basic physics of the greenhouse effect is long-established and well supported, and the broad direction of warming is not seriously disputed among researchers. At the same time, precise local predictions are genuinely uncertain: exactly how rainfall will change in one valley in one decade is much harder to state than the overall trend.</p>",
                "<blockquote><p>Confidence about the direction does not licence false precision about the detail. If a claim gives a specific figure for a specific street in a specific year with no range around it, treat it carefully. Saying plainly what is well established and what is not is a strength.</p></blockquote>",
                "<h3>Key takeaways</h3>",
                "<ul>",
                "<li>Weather is hours and days; climate is the pattern over decades.</li>",
                "<li>Variability is movement around an average; long-term change moves the average itself.</li>",
                "<li>The greenhouse effect is natural and necessary; human activity has strengthened it.</li>",
                "<li>Several gases matter, so emissions are expressed as carbon dioxide equivalent.</li>",
                "<li>The overall direction is well established; precise local predictions are not.</li>",
                "</ul>",
              ].join(""),
            },
            {
              kind: "reading",
              slug: "sample-cli-101-u-1-2",
              title: "Where organisational emissions come from",
              readingTitle: "Where organisational emissions come from",
              html: [
                "<h2>Where organisational emissions come from</h2>",
                "<p>You cannot reduce what you have not located. Most teams, asked where their emissions come from, name the bins and the lights. When someone finally looks properly, the answer is usually somewhere else entirely, and often somewhere less convenient.</p>",
                "<h3>Three familiar groupings</h3>",
                "<p>A common way to sort emissions splits them into three groups. This scope language was popularised by the GHG Protocol Corporate Standard, and it has spread because it is genuinely useful, not because it is compulsory.</p>",
                "<ul>",
                "<li><strong>Direct emissions</strong>, usually called scope 1 — from sources the organisation owns or controls. Gas boilers, company vehicles, on-site processes, and refrigerant that leaks from cooling equipment.</li>",
                "<li><strong>Purchased energy</strong>, usually called scope 2 — from generating the electricity, heat, steam or cooling that you buy and use. The fuel is burned at a power station rather than on your premises, but your demand is why it was burned.</li>",
                "<li><strong>Wider value chain</strong>, usually called scope 3 — everything else, upstream and downstream. Purchased goods and services, business travel, staff commuting, waste, transport and distribution, and what happens to anything you sell once it leaves you.</li>",
                "</ul>",
                "<h3>The awkward truth about the third group</h3>",
                "<p>For most office-based organisations, the third group is by far the largest. It is also the group where you have influence rather than control. That combination, big and indirect, is exactly why it gets left out, and leaving it out produces a picture that is flattering and misleading in the same breath. An organisation that reports only its boiler and its electricity is not lying, but it is describing a small corner of its own footprint.</p>",
                "<p>Influence is slower than control, and it reaches further. You cannot switch off a supplier the way you can switch off a boiler. You can, however, choose which suppliers you use, specify what you buy, decide how long equipment lasts, set a travel policy, and change what your product asks of the person who eventually uses it. Those levers are real, and they are usually available to more people in an organisation than the boiler is.</p>",
                "<blockquote><p>This credential builds literacy, not an audit-grade inventory. It should help you read a carbon report, follow the argument and ask sensible questions. It does not make you a carbon accountant, and it is not professional carbon-accounting certification. A defensible inventory needs a stated boundary, documented data and, in most cases, independent review.</p></blockquote>",
                "<h3>Try it</h3>",
                "<p>Write down the six activities your team does most often in a normal month. Beside each, mark whether the emissions are direct, purchased energy, or somewhere in the wider value chain. Then mark whether you could change that activity alone, with your manager, or only with a decision from somewhere above you. The pattern that appears on the page tells you where to start talking, and to whom.</p>",
                "<h3>Key takeaways</h3>",
                "<ul>",
                "<li>Emissions are commonly grouped as direct, purchased energy, and wider value chain.</li>",
                "<li>The scope language for these groups was popularised by the GHG Protocol Corporate Standard.</li>",
                "<li>For office-based organisations the value chain is usually the largest group, and the easiest to quietly omit.</li>",
                "<li>Influence over suppliers, purchases and travel is slower than direct control but reaches much further.</li>",
                "</ul>",
              ].join(""),
            },
          ],
        },
      ],
    },
    {
      slug: "sample-cli-101-sec-2",
      title: "Measure and reduce",
      subsections: [
        {
          slug: "sample-cli-101-sec-2-sub-1",
          title: "Counting honestly and cutting sensibly",
          units: [
            {
              kind: "reading",
              slug: "sample-cli-101-u-2-1",
              title: "Boundaries, activity data, and emission factors",
              readingTitle: "Boundaries, activity data, and emission factors",
              html: [
                "<h2>Boundaries, activity data, and emission factors</h2>",
                "<p>Every carbon figure you will ever be shown, however confident it looks on the slide, is built from three ingredients: a boundary, some activity data, and an emission factor. Learn those three and you can question any number without needing to be a specialist.</p>",
                "<h3>The boundary: what counts</h3>",
                "<p>The boundary states what is included. Which sites, which parts of the group, which year, and which of the three emission groupings are inside the total. Two organisations of the same size can publish very different figures purely because they drew different boundaries. That is not automatically dishonest. Boundaries have to be drawn somewhere, and a new reporter that starts with its own sites and its purchased energy is doing something reasonable. What is not acceptable is presenting a total without saying what it covers, because the reader then assumes it covers everything.</p>",
                "<h3>Activity data: what actually happened</h3>",
                "<p>Activity data is the record of how much of something took place. Kilowatt-hours of electricity, litres of diesel, kilometres flown, tonnes of waste collected, nights in hotels. Most of it already exists in your organisation, sitting in utility bills, fuel cards, expense claims, meter readings and booking systems. Gathering it is usually tedious rather than difficult.</p>",
                "<p>Quality varies, and that variation matters. A metered reading is stronger evidence than an estimate. A flight distance pulled from a booking system is stronger than a colleague recalling roughly where they went. Record where each number came from as you go, because six months later the source will matter as much as the figure, and nobody will remember it.</p>",
                "<h3>Emission factors: turning activity into an estimate</h3>",
                "<p>An emission factor converts activity data into an estimate of greenhouse gas emissions, expressed in carbon dioxide equivalent. Factors are published by national bodies and research organisations, and they are revised. An electricity factor changes as a country shifts its generation mix, so pairing this year's kilowatt-hours with a factor from years ago gives you a number that is confidently wrong. Always note which factor set and which year you used.</p>",
                "<blockquote><p>A carbon figure is an estimate, not a measurement, and you should say so. An estimate whose boundary and factor source are stated is more useful, and far more defensible, than a precise-looking number nobody can reconstruct.</p></blockquote>",
                "<h3>Try it</h3>",
                "<p>Take one real utility bill or one recent travel expense claim. Identify the activity data in it. Then write down the two things you would still need before you could state an emissions estimate: an appropriate factor for your country and year, and a clear statement of the boundary the figure sits inside. You will not produce an inventory this way, but you will understand precisely what one is made of.</p>",
                "<h3>Key takeaways</h3>",
                "<ul>",
                "<li>Every carbon figure combines a boundary, activity data and an emission factor.</li>",
                "<li>A boundary must be stated; an unstated boundary invites the reader to assume too much.</li>",
                "<li>Activity data mostly exists already, in bills, claims, meters and booking systems.</li>",
                "<li>Emission factors change over time, so record which set and year you used.</li>",
                "<li>Treat the result as an explainable estimate rather than a measurement.</li>",
                "</ul>",
              ].join(""),
            },
            {
              kind: "reading",
              slug: "sample-cli-101-u-2-2",
              title: "Avoid, reduce, substitute, and improve",
              readingTitle: "Avoid, reduce, substitute, and improve",
              html: [
                "<h2>Avoid, reduce, substitute, and improve</h2>",
                "<p>Once you know roughly where emissions come from, the question becomes what to do about them. A reduction hierarchy is simply a running order. It puts the options that change the most at the top, so that effort is not spent polishing an activity that should not be happening in the first place.</p>",
                "<h3>The four steps</h3>",
                "<ol>",
                "<li><strong>Avoid</strong> — do not do the emitting activity at all. The trip nobody needed to take, the equipment nobody needed to buy, the empty building nobody needed to heat. This is the largest and usually the cheapest reduction available, and it is the step most often skipped, because avoiding something feels uncomfortably like doing nothing.</li>",
                "<li><strong>Reduce</strong> — do the activity, but less of it, or less intensively. Two visits combined into one journey. A lower heating setting. A longer life for a laptop that still works perfectly well.</li>",
                "<li><strong>Substitute</strong> — meet the same need in a lower-impact way. Rail rather than a short flight. An online meeting rather than a journey where presence adds little. A renewable electricity contract rather than the default supply.</li>",
                "<li><strong>Improve</strong> — make whatever remains more efficient. Insulation, better controls, efficient lighting, driver training, newer equipment that does the same job for less energy.</li>",
                "</ol>",
                "<p>The order matters because work done lower in the list is easily undone higher up. Fitting an efficient boiler in a building that is heated all weekend when nobody is in it is an improvement bolted on top of a failure to avoid. The efficiency is real, and it is being spent on something that did not need to happen.</p>",
                "<h3>Where offsetting sits</h3>",
                "<p>Offsetting, which means paying for emissions reductions somewhere else, comes after these four steps rather than instead of them. It is not covered in depth here. The honest position is straightforward: buying an offset does not by itself make an activity, a product or an organisation sustainable, and describing it that way is the fastest route to losing the trust of your own colleagues.</p>",
                "<h3>Impact order is not cost order</h3>",
                "<p>The hierarchy ranks options by how much they change, not by how much they cost or how easy they are. Many avoid and reduce actions cost nothing and can start this month. Many improve actions need capital and repay it over years. Real plans therefore hold two lists at once: the cheap, quick actions that build credibility and free up budget, and the capital projects that are worth planning carefully, often timed to coincide with the moment equipment has to be replaced anyway.</p>",
                "<blockquote><p>A long payback is a reason to plan an action properly, not a reason to pretend it does not exist. Say what you are deferring and why, so that it can be picked up rather than forgotten.</p></blockquote>",
                "<h3>Key takeaways</h3>",
                "<ul>",
                "<li>Work through avoid, reduce, substitute and improve, in that order.</li>",
                "<li>Avoiding an activity is the biggest lever and the one most often skipped.</li>",
                "<li>Efficiency gains are easily wasted on activities that should have been avoided.</li>",
                "<li>Offsetting sits after the hierarchy, not in place of it, and does not by itself make anything sustainable.</li>",
                "<li>Impact order and cost order are different; a good plan runs both lists side by side.</li>",
                "</ul>",
              ].join(""),
            },
          ],
        },
      ],
    },
    {
      slug: "sample-cli-101-sec-3",
      title: "Apply and check",
      subsections: [
        {
          slug: "sample-cli-101-sec-3-sub-1",
          title: "Scenario and knowledge check",
          units: [
            {
              kind: "reading",
              slug: "sample-cli-101-u-3-1",
              title: "Workplace scenario — Travel and energy choices",
              readingTitle: "Workplace scenario — Travel and energy choices",
              html: [
                "<h2>Workplace scenario — Travel and energy choices</h2>",
                "<p>You work at a research agency of about sixty people in one leased office. The board has approved a first carbon reduction plan and asked you to sequence it. A rough estimate has been assembled from utility bills, expense claims and a staff survey. Everyone involved accepts that it is an estimate rather than an audit-grade inventory, and that some of the data is thin.</p>",
                "<p>Here is what it shows, and what surrounds it.</p>",
                "<ul>",
                "<li><strong>Business travel</strong> — the client-facing team flies regularly to clients abroad. This appears to be the single largest item in the estimate. The partners believe visiting in person is what wins and keeps the work.</li>",
                "<li><strong>Office energy</strong> — a full retrofit has been quoted: better controls, efficient lighting and insulation. The saving is genuine, the capital cost is large, and the payback runs past the four years left on the lease. The landlord would keep the improved building.</li>",
                "<li><strong>Commuting</strong> — most staff drive alone. Hybrid working has already cut this, and there is a live internal argument about returning to the office five days a week.</li>",
                "<li><strong>Equipment</strong> — laptops are replaced on a fixed three-year cycle whether or not they still work.</li>",
                "<li><strong>Communications</strong> — the sales team would like to describe the agency as carbon neutral as soon as possible, because clients keep asking.</li>",
                "</ul>",
                "<h3>The tension</h3>",
                "<p>The largest item is the one that generates fee income. The most substantial energy measure has a payback the lease will not cover. Commuting is influence, not control, and it is tangled up in a dispute about office days that has nothing to do with carbon. You cannot do everything, and doing the easiest thing first will be noticed.</p>",
                "<h3>Your task</h3>",
                "<p>Choose what to start in the first year and in what order. Decide what you will deliberately defer, and be able to say why. Then decide what you will tell the sales team.</p>",
                "<h3>A reasoned model response</h3>",
                "<p>This is one defensible answer. Others exist, and the reasoning matters more than the ranking.</p>",
                "<ol>",
                "<li><strong>Start with travel, using the hierarchy rather than a ban.</strong> It is the largest item and it can move without capital. Agree with the partners which client moments genuinely need physical presence, such as a pitch or a difficult renewal, and which are routine updates that an online meeting handles. Combine trips into single journeys. Use rail where the route allows it. A ban would be overruled the first time a major client asked for a visit; a test applied before booking survives contact with commercial reality.</li>",
                "<li><strong>Take the cheap energy and equipment actions now.</strong> Move laptops to condition-based replacement, which cuts emissions and saves money. Fit efficient lighting and simple heating controls where the payback is short. These are improve measures, but they cost little and they demonstrate that the plan produces action.</li>",
                "<li><strong>Defer the full retrofit, and say so openly.</strong> With four years left on the lease, the payback lands outside the term and the landlord captures the value. Instead, start a conversation with the landlord about sharing the cost, and put a metered baseline in place so the business case is solid when the lease is renegotiated. Deferring with a reason and a date is planning; deferring quietly is avoidance.</li>",
                "<li><strong>Support commuting change without weaponising carbon.</strong> Offer cycle storage, a lift-sharing board and help with season tickets. Do not use emissions as ammunition in the office-days argument, which is a workforce decision with its own reasons. Carbon claims used to win an unrelated fight are remembered, and they cost you credibility on everything that follows.</li>",
                "<li><strong>Tell the sales team not yet.</strong> The estimate is not audit-grade, the reductions have not been delivered, and calling the agency carbon neutral on the strength of a plan would be a claim it cannot defend. Offer them something true instead: what has been measured, what is being changed, and by when.</li>",
                "</ol>",
                "<p>A different agency could reasonably reach a different order. If the partners judged that reducing client visits would cost more revenue than the firm could absorb this year, starting with energy and equipment while building the travel case slowly would be defensible, provided the agency says honestly that travel is its largest item rather than pretending otherwise. What is not defensible is picking the smallest item because it is the easiest, and then describing the result as sustainability.</p>",
                "<h3>Key takeaways</h3>",
                "<ul>",
                "<li>Start where the emissions actually are, even when that is commercially awkward.</li>",
                "<li>Tests and criteria survive better than bans, because they leave room for judgement.</li>",
                "<li>A long payback beyond a lease term is a reason to plan and negotiate, not to stay silent.</li>",
                "<li>Do not use carbon as leverage in an argument that is really about something else.</li>",
                "<li>Say only what you can defend; an honest partial claim beats an impressive one you cannot support.</li>",
                "</ul>",
              ].join(""),
            },
            {
              kind: "mcq",
              slug: "sample-cli-101-u-3-2",
              title: "Knowledge check",
              questions: [
                {
                  id: "q1",
                  prompt:
                    "Which statement best distinguishes weather from climate?",
                  options: [
                    {
                      id: "a",
                      text: "Weather is what forecasters measure, while climate is what models predict about the years ahead.",
                    },
                    {
                      id: "b",
                      text: "Weather changes from day to day, while climate stays fixed unless human activity alters it.",
                    },
                    {
                      id: "c",
                      text: "Weather is what the atmosphere does over hours or days; climate is the pattern formed over decades.",
                    },
                    {
                      id: "d",
                      text: "Weather affects a single town or region, while climate is only ever described for the planet as a whole.",
                    },
                  ],
                  correctOptionId: "c",
                  explanation:
                    "Weather is short-term and climate is the long-term pattern. This is why a single cold fortnight says almost nothing about a decades-long trend, in either direction.",
                },
                {
                  id: "q2",
                  prompt: "Which statement about the greenhouse effect is accurate?",
                  options: [
                    {
                      id: "a",
                      text: "It is a natural process that human activity has strengthened by raising the concentration of certain gases.",
                    },
                    {
                      id: "b",
                      text: "It began with industrialisation, because the gases involved were absent from the atmosphere before then.",
                    },
                    {
                      id: "c",
                      text: "It works by trapping incoming sunlight before it reaches the surface, rather than acting on outgoing heat.",
                    },
                    {
                      id: "d",
                      text: "It is driven by carbon dioxide alone, which is why the other gases are left out of a carbon figure.",
                    },
                  ],
                  correctOptionId: "a",
                  explanation:
                    "The effect is natural and necessary, and it works on outgoing heat rather than incoming sunlight. Human activity has strengthened it, and several gases contribute, not only carbon dioxide.",
                },
                {
                  id: "q3",
                  prompt:
                    "Your office uses electricity bought from the grid. Which grouping do the resulting emissions belong to?",
                  options: [
                    {
                      id: "a",
                      text: "Direct emissions, because the organisation controls the office where that electricity is consumed.",
                    },
                    {
                      id: "b",
                      text: "Wider value-chain emissions, because a separate supplier generated the electricity further upstream.",
                    },
                    {
                      id: "c",
                      text: "They sit in the power station's total rather than yours, because the fuel was burned on its site.",
                    },
                    {
                      id: "d",
                      text: "Purchased-energy emissions, usually called scope 2, covering bought electricity, heat and cooling.",
                    },
                  ],
                  correctOptionId: "d",
                  explanation:
                    "Bought electricity, heat, steam and cooling form their own grouping, usually called scope 2. The fuel is burned elsewhere, but your demand is the reason it was burned, so the emissions are attributed to you.",
                },
                {
                  id: "q4",
                  prompt: "What does an emission factor do?",
                  options: [
                    {
                      id: "a",
                      text: "It sets the maximum quantity of greenhouse gas an organisation is allowed to release in a reporting year.",
                    },
                    {
                      id: "b",
                      text: "It converts activity data, such as kilowatt-hours or litres of fuel, into an emissions estimate.",
                    },
                    {
                      id: "c",
                      text: "It is a direct physical measurement of the gas leaving a building, a vehicle or a process.",
                    },
                    {
                      id: "d",
                      text: "It defines which sites and subsidiaries sit inside the organisation's reporting boundary.",
                    },
                  ],
                  correctOptionId: "b",
                  explanation:
                    "A factor turns activity data into an estimate, usually in carbon dioxide equivalent. Deciding what is included is the boundary, which is a separate ingredient, and the result remains an estimate rather than a physical measurement.",
                },
                {
                  id: "q5",
                  prompt:
                    "A team fits more efficient heating controls in a building that is heated all weekend while it stands empty. Where does this sit in the reduction hierarchy?",
                  options: [
                    {
                      id: "a",
                      text: "It is an avoid measure, because the controls prevent energy that would otherwise have been used.",
                    },
                    {
                      id: "b",
                      text: "It is a substitute measure, because the efficient controls have replaced the older and weaker ones.",
                    },
                    {
                      id: "c",
                      text: "It is an improve measure, and the avoid step of not heating an empty building has been skipped.",
                    },
                    {
                      id: "d",
                      text: "It is a reduce measure, so the hierarchy has been followed in the order that it recommends.",
                    },
                  ],
                  correctOptionId: "c",
                  explanation:
                    "Better controls make an activity more efficient, which is the improve step. The larger and cheaper option, not heating the building when nobody is there, sits at the avoid step and should come first.",
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};
