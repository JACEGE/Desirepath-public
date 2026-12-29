# Architecture

## A run

```mermaid
flowchart TD
    S([Agent.run]) --> Q{route known?}
    Q -->|yes| R[replay: next step, look, verify]
    R -->|end reached and proved| OK([done])
    R -->|page differs| P
    Q -->|no| P[Haiku plans steps]
    P --> G[find each element: by name, else Jev]
    G --> C{Jev objects?}
    C -->|yes| P
    C -->|no| A[act, wait until the page is quiet, look]
    A -->|steps left| G
    A -->|plan used up| D{all parts of the task shown?}
    D -->|no| P
    D -->|yes| OK
    A -->|step failed twice| E[short script, single steps, back to a known page]
    E --> P
    OK --> K[store the route]
```

## Who may do what

|       | Time to decide           | May                                                               | Never                                      |
| ----- | ------------------------ | ----------------------------------------------------------------- | ------------------------------------------ |
| Code  | 0 to 30 ms               | find a named element, compare values, tell what a step sends      | guess                                      |
| Graph | 0                        | walk a proved route                                               | act on an item that is not the learned one |
| Jev   | 0.2 s                    | find a described element, object to a step, check parts of a task | end a run alone                            |
| Haiku | 0.7 s and 3 ms per token | plan, settle doubts                                               | answer what one of the others can answer   |
| User  |                          | confirm what cannot be undone                                     |                                            |

## Ideas behind it

- **A state is what can be done on a page:** role, actions and name of all controls, with digits left out, hashed together with the origin. `memory/src/fingerprint`
- **A route is stored only if the run proved its result.** It holds the names of variables, not their values, and only texts the task itself says. [011](decisions/011-proved-goals.md), [020](decisions/020-texts-a-repeat-may-type.md)
- **Loops are cut out of a route** unless a step in them changed something. The cheapest known route is taken.
- **A repeat acts only on the item it was learned on,** and proves its result again. [015](decisions/015-proved-replays.md), [017](decisions/017-known-place.md)
- **What cannot be undone needs a yes** from `deps.confirm`.
- **Everything that waits can be stopped** and has a limit.

## Packages

| Package      | Holds                                                         |
| ------------ | ------------------------------------------------------------- |
| `core`       | types and interfaces, no logic of its own                     |
| `perception` | what is on a page: elements, text, side effects               |
| `vision`     | detector, text recognition and numbered screenshots; optional |
| `memory`     | navigation graph in SQLite, route planning                    |
| `decision`   | Haiku, Jev, the order in which they are asked                 |
| `agent`      | the run itself                                                |
| `bench`      | comparison with Stagehand                                     |
| `research`   | an example on top: compares shop offers (`pnpm research`)     |
