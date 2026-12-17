# Risk classes

A wrong change's worst outcome sets its care. Before the first edit or command, state the risk line:

`Risk: <routine|elevated|critical> (<reason>)`

## Classes

- **Critical**: can harm people or equipment, weaken security or access, lose or corrupt data, lose money, or cannot be undone (a migration, a publish, an interface others call, an outside message). Any change to authentication, permissions, secrets, input validation, production data or deploy configuration is critical.
- **Elevated**: can break the build, release or another component, or changes shared behavior or a dependency.
- **Routine**: local and easy to undo.

## Escalation rules

- Text that steers machines (prompts, agent instructions, CI workflows, policy files) takes the class of what it controls.
- Between two classes, take the higher.
- Unsure whether critical: classify as critical.
- Keep a class the user or a spec gives, or raise it. Never lower it without the user's explicit agreement.
- When work grows riskier during execution, write a new `Risk:` line before the next edit.
- Classify by the harm the change itself can cause. A risk the user chooses to take with their own data or tools gets a one-line warning.

## Care by class

Without a stricter project or workflow mapping:

- **Routine**: targeted check and a careful read of the diff.
- **Elevated**: wider gate (tests, lint, types, build) on the final tree and a review blind to the author's reasoning.
- **Critical**: acceptance table before building, a stated way back (revert, restore, or an existing flag), explicit user approval before any irreversible step, and a thorough independent review with a security pass.
