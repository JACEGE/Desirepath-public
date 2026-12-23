/**
 * Why an action did not work, in our own words, so that a model may read it. Playwright's messages
 * quote typed values and page source. It reads on from the element ("takes a date"). Never holds the value itself; page text goes through `pageText`.
 */
export class ActionError extends Error {}
