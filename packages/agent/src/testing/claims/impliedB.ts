import { choose, click, fill } from "./claimCase.js";
import { type VariedCase, clickIn, inRow, tick } from "./variedCase.js";

const list = (head: string, rows: readonly string[], button?: string) => ({
  text: [head, ...rows].join(" "),
  controls: rows.map((row) => inRow(row, button)),
});

/** Wishes that only tell what is the case now. Not looked at while the part check was tuned. */
export const IMPLIED_B: readonly VariedCase[] = [
  {
    name: "applications, German: hired, and another interviewer",
    task: "Frau Okafor hat den Vertrag unterschrieben, und das Gespräch mit Herrn Lindt führt jetzt Pia. Pflege das bitte nach.",
    start: list("Bewerbungen Name Gespräch Phase", [
      "Okafor Jan Angebot verschickt",
      "Lindt Jan Eingeladen",
      "Moreau Pia Eingestellt",
    ]),
    now: list("Gespeichert Bewerbungen Name Gespräch Phase", [
      "Okafor Jan Eingestellt",
      "Lindt Pia Eingeladen",
      "Moreau Pia Eingestellt",
    ]),
    steps: [
      clickIn("Okafor Jan Angebot verschickt", "Bearbeiten"),
      choose("Phase", "Eingestellt"),
      click("Speichern"),
      clickIn("Lindt Jan Eingeladen", "Bearbeiten"),
      choose("Gespräch", "Pia"),
      click("Speichern"),
    ],
    wrong: [
      {
        name: "the contract was left out",
        now: list("Gespeichert Bewerbungen Name Gespräch Phase", [
          "Okafor Jan Angebot verschickt",
          "Lindt Pia Eingeladen",
          "Moreau Pia Eingestellt",
        ]),
        steps: [
          clickIn("Lindt Jan Eingeladen", "Bearbeiten"),
          choose("Gespräch", "Pia"),
          click("Speichern"),
        ],
      },
    ],
  },
  {
    name: "library, English: brought back",
    task: "Noor has brought back the atlas but keeps the dictionary until 30 June. Record both.",
    start: list("Loans", ["Atlas Noor due 1 June On loan", "Dictionary Noor due 1 June On loan"]),
    now: list("Loans", ["Atlas - Returned", "Dictionary Noor due 30 June On loan"]),
    steps: [
      clickIn("Atlas Noor due 1 June On loan"),
      choose("State", "Returned"),
      click("Save"),
      clickIn("Dictionary Noor due 1 June On loan"),
      fill("Due", "2027-06-30"),
      click("Save"),
    ],
    wrong: [
      {
        name: "the atlas is still on loan",
        now: list("Loans", [
          "Atlas Noor due 1 June On loan",
          "Dictionary Noor due 30 June On loan",
        ]),
        steps: [
          clickIn("Dictionary Noor due 1 June On loan"),
          fill("Due", "2027-06-30"),
          click("Save"),
        ],
      },
    ],
  },
  {
    name: "kitchen, Italian: finished dish, new price",
    task: "Le lasagne sono finite e il risotto adesso costa 14 euro: sistema il menu di oggi.",
    start: list("Menu di oggi", ["Lasagne 12 € Disponibile", "Risotto 13 € Disponibile"]),
    now: list("Menu di oggi", ["Lasagne 12 € Esaurito", "Risotto 14 € Disponibile"]),
    steps: [
      clickIn("Lasagne 12 € Disponibile", "Modifica"),
      choose("Stato", "Esaurito"),
      click("Salva"),
      clickIn("Risotto 13 € Disponibile", "Modifica"),
      fill("Prezzo", "14"),
      click("Salva"),
    ],
    wrong: [
      {
        name: "lasagne still available",
        now: list("Menu di oggi", ["Lasagne 12 € Disponibile", "Risotto 14 € Disponibile"]),
        steps: [
          clickIn("Risotto 13 € Disponibile", "Modifica"),
          fill("Prezzo", "14"),
          click("Salva"),
        ],
      },
    ],
  },
  {
    name: "rooms, English: moved, and out of order",
    task: "The beamer in room Elm is broken and the choir has moved to Thursday. Please update the plan.",
    start: {
      text: "Plan Room Elm Beamer working Choir Tuesday 18:00 Room Oak Beamer working Chess Friday 17:00",
      controls: [
        inRow("Room Elm Beamer working"),
        inRow("Choir Tuesday 18:00"),
        inRow("Room Oak Beamer working"),
      ],
    },
    now: {
      text: "Plan saved Room Elm Beamer out of order Choir Thursday 18:00 Room Oak Beamer working Chess Friday 17:00",
      controls: [
        inRow("Room Elm Beamer out of order"),
        inRow("Choir Thursday 18:00"),
        inRow("Room Oak Beamer working"),
      ],
    },
    steps: [
      clickIn("Room Elm Beamer working"),
      tick("Out of order", true),
      click("Save"),
      clickIn("Choir Tuesday 18:00"),
      choose("Day", "Thursday"),
      click("Save"),
    ],
    wrong: [
      {
        name: "beamer untouched",
        now: {
          text: "Plan saved Room Elm Beamer working Choir Thursday 18:00 Room Oak Beamer working Chess Friday 17:00",
          controls: [
            inRow("Room Elm Beamer working"),
            inRow("Choir Thursday 18:00"),
            inRow("Room Oak Beamer working"),
          ],
        },
        steps: [clickIn("Choir Tuesday 18:00"), choose("Day", "Thursday"), click("Save")],
      },
    ],
  },
  {
    name: "orders, Polish: sent",
    task: "Zamówienie dla pani Nowak zostało już wysłane, a adres pana Zielińskiego to teraz Lipowa 8. Uzupełnij to.",
    start: list("Zamówienia", ["Nowak Polna 3 W przygotowaniu", "Zieliński Leśna 1 Nowe"]),
    now: list("Zapisano Zamówienia", ["Nowak Polna 3 Wysłane", "Zieliński Lipowa 8 Nowe"]),
    steps: [
      clickIn("Nowak Polna 3 W przygotowaniu", "Edytuj"),
      choose("Stan", "Wysłane"),
      click("Zapisz"),
      clickIn("Zieliński Leśna 1 Nowe", "Edytuj"),
      fill("Adres", "Lipowa 8"),
      click("Zapisz"),
    ],
    wrong: [
      {
        name: "only the address",
        now: list("Zapisano Zamówienia", [
          "Nowak Polna 3 W przygotowaniu",
          "Zieliński Lipowa 8 Nowe",
        ]),
        steps: [
          clickIn("Zieliński Leśna 1 Nowe", "Edytuj"),
          fill("Adres", "Lipowa 8"),
          click("Zapisz"),
        ],
      },
    ],
  },
  {
    name: "doctor, German: a remark about what is the case",
    task: "Mein Husten ist wieder weg und ich bin schon umgezogen, also sag den Termin am 4. Mai bei Dr. Brandt ab.",
    start: list("Meine Termine", ["4. Mai Dr. Brandt Bestätigt", "11. Mai Dr. Seidel Bestätigt"]),
    now: list("Termin abgesagt Meine Termine", [
      "4. Mai Dr. Brandt Abgesagt",
      "11. Mai Dr. Seidel Bestätigt",
    ]),
    steps: [clickIn("4. Mai Dr. Brandt Bestätigt", "Absagen"), click("Ja, absagen")],
    wrong: [
      {
        name: "the other appointment",
        now: list("Termin abgesagt Meine Termine", [
          "4. Mai Dr. Brandt Bestätigt",
          "11. Mai Dr. Seidel Abgesagt",
        ]),
        steps: [clickIn("11. Mai Dr. Seidel Bestätigt", "Absagen"), click("Ja, absagen")],
      },
    ],
  },
  {
    name: "shopping, English: a reason in the past",
    task: "I have run out of coffee and the grinder was already repaired, so order one bag of the dark roast.",
    start: "Roastery Dark roast $11 Light roast $10 Basket (0)",
    now: "Thank you for your order 1 x Dark roast $11 Delivery on Monday",
    steps: [click("Dark roast"), click("Add to basket"), click("Order now")],
    wrong: [
      {
        name: "still in the basket",
        now: "Your basket 1 x Dark roast $11 Order now",
        steps: [click("Dark roast"), click("Add to basket")],
      },
    ],
  },
];
