# 014 - Effects that come late

Status: accepted (2026-12-24).

A click can show its result seconds later. Judged at once it had "no visible change": the control was blocked, and
scripts, picks and vision tried to repair a step that had worked.

**Where.** All waiting beyond the settle is in `ContentWait`, shared by a run's actors, replay included.

| Waits while                                                                                                           | At most            |
| --------------------------------------------------------------------------------------------------------------------- | ------------------ |
| the page has not built its content (as before)                                                                        | 3 s, twice per run |
| the page says or draws that it is at work, by a sign that came with the step (`workSigns`)                            | 20 s, once in vain |
| nothing visible changed and a request of the step has no answer (`StepRequests`, not typing)                          | 10 s, once in vain |
| a planned `wait` (`PageWait`): 2 s on an idle page, 8 s when planned there again, 2 s once the page changed otherwise | 20 s               |

"In vain" = the limit was reached. After that the signs of the site are not believed again. A step that is still at
work when it is given up does not block its control, and the history says so.

**Signs.** Words ("Loading", "Saving..." in the used button or a live region) always count. A spinner or busy region
only while the page's text is the same as before. A progress bar with a value never does: a task may want something
done before it is full.

**Pages that are never idle.** A request counts for a step when it starts between the action and the end of the settle and
its address (method, origin, path) is not known as the page's own: requested while no step ran, open for 5 s across
steps, or waited for in vain before. Beacons, sockets and event streams are never looked at; a stream is answered with
its headers. Limit: an app that sends everything to one address (GraphQL) and polls there has no usable requests, only
signs.

**Back.** `StartPage` compares the tab's history (CDP `Page.getNavigationHistory`) with where the run began and refuses to
go before that. Other browsers do not tell; there it is not checked.
