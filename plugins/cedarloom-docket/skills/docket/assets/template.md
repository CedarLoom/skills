<!--
The docket template: how one bulk text of open questions looks. HTML comments like this one are left out of the output.

Placeholders, each written {{name}}:
- Whole text: {{summary}} where things stand, {{count}} the number of questions, {{answer}} a sample reply that
  takes every recommendation (1 yes, 2 B, 3 keep), and the {{#questions}} ... {{/questions}} section, repeated per question.
- In {{#questions}}: {{n}} its number, {{question}}, {{context}} why it is open, {{recommended}} the recommended
  option key or answer, {{reason}} why, and the {{#options}} ... {{/options}} section, repeated per option.
- In {{#options}}: {{key}} what the reply names (A, yes), {{text}} the option.

Each question must show {{n}}, {{question}}, the {{#options}} section with {{key}} and {{text}}, and {{recommended}},
so that a reply such as `1 B` or `ok` means what the user saw.

A line holding only a section tag prints nothing, and runs of blank lines print as one. A template without a
{{#questions}} section is the block of each question: it takes the place of the one below, and the summary and answer
lines stay.
-->
{{summary}}

{{#questions}}
{{n}}. **{{question}}** {{context}}
{{#options}}
   - {{key}}: {{text}}
{{/options}}
   - Recommended: {{recommended}}. {{reason}}

{{/questions}}

Answer in one reply, for example `{{answer}}`, or `ok` to take every recommendation.
