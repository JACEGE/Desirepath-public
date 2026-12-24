import { choose, click, fill } from "./claimCase.js";
import { type VariedCase, tick } from "./variedCase.js";

/** The part check was tuned on these. */
export const VARIED_B: readonly VariedCase[] = [
  {
    name: "tasks, English: told as a story",
    task: "I finished the quarterly report yesterday, so tick it off. The dentist appointment moved to 21 May.",
    start: "To do Quarterly report 30 April Dentist appointment 14 May Call Sam",
    now: "To do Dentist appointment 21 May Call Sam Done Quarterly report",
    steps: [
      tick("Quarterly report", true),
      click("Dentist appointment"),
      fill("Due", "2027-05-21"),
      click("Save"),
    ],
    wrong: [
      {
        name: "the appointment is still on its old day",
        now: "To do Dentist appointment 14 May Call Sam Done Quarterly report",
        steps: [tick("Quarterly report", true)],
      },
      {
        name: "another task ticked off",
        now: "To do Quarterly report 30 April Dentist appointment 21 May Done Call Sam",
        steps: [
          tick("Call Sam", true),
          click("Dentist appointment"),
          fill("Due", "2027-05-21"),
          click("Save"),
        ],
      },
    ],
  },
  {
    name: "music, German: a new list with two songs",
    task: "Erstelle eine Playlist namens „Lauf, Anna, lauf“ und füge Song 2 sowie Heroes hinzu.",
    start: "Bibliothek Playlists Neue Playlist Suche",
    now: "Lauf, Anna, lauf 2 Titel Song 2 Blur Heroes David Bowie Abspielen",
    steps: [
      click("Neue Playlist"),
      fill("Name", "Lauf, Anna, lauf"),
      click("Erstellen"),
      fill("Suche", "Song 2"),
      click("Hinzufügen Song 2 - Blur"),
      fill("Suche", "Heroes"),
      click("Hinzufügen Heroes - David Bowie"),
    ],
    wrong: [
      {
        name: "the second song is another one",
        now: "Lauf, Anna, lauf 2 Titel Song 2 Blur Hero Mariah Carey Abspielen",
        steps: [
          click("Neue Playlist"),
          fill("Name", "Lauf, Anna, lauf"),
          click("Erstellen"),
          fill("Suche", "Song 2"),
          click("Hinzufügen Song 2 - Blur"),
          fill("Suche", "Hero"),
          click("Hinzufügen Hero - Mariah Carey"),
        ],
      },
    ],
  },
  {
    name: "news, English: a filter with the page as its proof",
    task: "Show only articles about climate from the last week.",
    start: "Latest Sport Climate Politics Any time Past day Past week",
    now: {
      url: "http://site.test/news?topic=climate&since=7d",
      text: "Articles 14 results Topic: Climate Date: Past week Sea ice at a low New wind farm opens",
    },
    steps: [click("Climate"), choose("Date", "Past week")],
    wrong: [
      {
        name: "the last day instead",
        now: {
          url: "http://site.test/news?topic=climate&since=1d",
          text: "Articles 2 results Topic: Climate Date: Past day Sea ice at a low",
        },
        steps: [click("Climate"), choose("Date", "Past day")],
      },
      {
        name: "no date at all",
        now: {
          url: "http://site.test/news?topic=climate",
          text: "Articles 380 results Topic: Climate Sea ice at a low New wind farm opens",
        },
        steps: [click("Climate")],
      },
    ],
  },
  {
    name: "library, French: extend one loan, leave the other",
    task: "Prolonge le prêt de « L'Étranger ». Ne touche pas aux autres livres.",
    start: "Mes prêts L'Étranger 12 mai Prolonger La Peste 14 mai Prolonger",
    now: "Prêt prolongé Mes prêts L'Étranger 2 juin La Peste 14 mai Prolonger",
    steps: [{ ...click("Prolonger"), context: "L'Étranger 12 mai" }],
    wrong: [
      {
        name: "the other book",
        now: "Prêt prolongé Mes prêts L'Étranger 12 mai Prolonger La Peste 4 juin",
        steps: [{ ...click("Prolonger"), context: "La Peste 14 mai" }],
      },
    ],
  },
];
