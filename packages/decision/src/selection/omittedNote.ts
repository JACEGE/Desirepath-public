/** Tells a model that the list it sees is a selection ("" when nothing was left out). */
export function omittedNote(omitted: number): string {
  return omitted > 0
    ? `${omitted} more interactive elements on the page are not listed (lower relevance to the goal); if none of the listed elements helps, answer null.\n`
    : "";
}
