# Roadmap

## Open

1. **Benchmark the current version** ([how](benchmark.md)). Everything since record 016 was only tested on local pages with
   scripted models. Until that is done, no more work on speed.
2. **More repeats without a model.** In the last full benchmark 16 of 50 repeats needed Haiku and took 89 % of the time of all repeats.
   The report now says why each one did. Start with the most frequent reason.
3. **Errors nobody looks at.** "Save" shows an error on a page the plan leaves at once, and the run ends as done. The same with a repeat
   that ends while the page still asks its server whether anybody is signed in.
4. **Fields that change what was typed.** Tell the models what a field shows instead of holding the step back,
   see [021](decisions/021-fields-are-not-read-back.md).
5. **Describe what is not visible yet.** A plan ends where Haiku does not know the name of the next link. It could say
   what it looks for, and Jev finds it on the next page.

## Tried and dropped

| Idea                                             | Why                                                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Jev plans whole pages                            | 6 of 37 runs without Haiku, median 10.6 s against 7.7 s                                            |
| Predict the map from the page, Jev picks the way | tasks change the page 1.8 times on average, the rest is fields and buttons                         |
| Jev moves ahead while Haiku thinks               | sure and harmless in 9 of 99 plans, 0.14 s at most                                                 |
| Jev ends a run alone                             | 0.7 s faster, wrongly done whenever an error came late ([018](decisions/018-faster-first-runs.md)) |
| Acting while the page still loads                | 9.2 to 3.3 s on a heavy page, but the wrong item 9 of 9 times (018)                                |
| Clicking again when nothing happened             | ordered twice ([023](decisions/023-buttons-nobody-hears-yet.md))                                   |
| Prefetching links                                | prefetching "Log out" ended the session                                                            |
| Another language than TypeScript                 | our own code is 5 to 10 % of a run, the rest is waiting for page and models                        |
| A shorter prompt                                 | 3,000 and 15,000 input tokens took equally long; output costs 3 ms per token                       |

## Learned

- Haiku needs 0.7 s to its first word, whatever you ask. Only fewer or earlier questions save time.
- Its thinking time also protects: late errors show up in it. Whoever removes it has to replace that.
- A half-loaded page looks complete. Nothing on it says that the list will be sorted in a moment.
- Our own tests were green each time a reviewer who had not written the code broke it. For anything about speed or safety, let somebody
  attack it: old version against new, and only cases where new is worse count.
- When every safeguard leads to the next one, the idea is wrong, not the safeguard.
