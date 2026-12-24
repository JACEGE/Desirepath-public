import { choose, click, fill } from "./claimCase.js";
import { type VariedCase, clickIn, inRow } from "./variedCase.js";

const table = (head: string, rows: readonly string[], button?: string) => ({
  text: `${head} ${rows.join(" ⋯ ")} ⋯`,
  controls: rows.map((row) => inRow(row, button)),
});

/** Wishes that only tell what is the case now. The part check was tuned on these. */
export const IMPLIED_A: readonly VariedCase[] = [
  {
    name: "repairs, English: taken over and already under way",
    task: "Marta is looking after the broken boiler and has already begun, so please bring the list up to date.",
    start: table("Repairs What Who State", [
      "Leaking tap Ivo Finished",
      "Broken boiler - Waiting",
      "Cracked window Ivo Under way",
    ]),
    now: table("Saved Repairs What Who State", [
      "Leaking tap Ivo Finished",
      "Broken boiler Marta Under way",
      "Cracked window Ivo Under way",
    ]),
    steps: [
      clickIn("Broken boiler - Waiting"),
      choose("Who", "Marta"),
      choose("State", "Under way"),
      click("Save"),
    ],
    wrong: [
      {
        name: "only the name was entered",
        now: table("Saved Repairs What Who State", [
          "Leaking tap Ivo Finished",
          "Broken boiler Marta Waiting",
          "Cracked window Ivo Under way",
        ]),
        steps: [clickIn("Broken boiler - Waiting"), choose("Who", "Marta"), click("Save")],
      },
    ],
  },
  {
    name: "invoices, German: paid",
    task: "Die Rechnung von Bäcker Holm ist inzwischen bezahlt, trag das bitte ein. Der Betrag war übrigens 84 Euro statt 48.",
    start: table("Rechnungen Firma Betrag Stand", [
      "Bäcker Holm 48,00 € Offen",
      "Druckerei Sand 210,00 € Bezahlt",
      "Holm Gartenbau 95,00 € Offen",
    ]),
    now: table("Änderungen gespeichert Rechnungen Firma Betrag Stand", [
      "Bäcker Holm 84,00 € Bezahlt",
      "Druckerei Sand 210,00 € Bezahlt",
      "Holm Gartenbau 95,00 € Offen",
    ]),
    steps: [
      clickIn("Bäcker Holm 48,00 € Offen", "Bearbeiten"),
      fill("Betrag", "84,00"),
      choose("Stand", "Bezahlt"),
      click("Speichern"),
    ],
    wrong: [
      {
        name: "only the amount",
        now: table("Änderungen gespeichert Rechnungen Firma Betrag Stand", [
          "Bäcker Holm 84,00 € Offen",
          "Druckerei Sand 210,00 € Bezahlt",
          "Holm Gartenbau 95,00 € Offen",
        ]),
        steps: [
          clickIn("Bäcker Holm 48,00 € Offen", "Bearbeiten"),
          fill("Betrag", "84,00"),
          click("Speichern"),
        ],
      },
    ],
  },
  {
    name: "events, Spanish: cancelled",
    task: "El taller de cerámica se ha cancelado y el de pintura pasa al aula 5. Actualiza el programa.",
    start: table("Programa Taller Aula Estado", [
      "Cerámica Aula 2 Confirmado",
      "Pintura Aula 3 Confirmado",
      "Danza Aula 1 Cancelado",
    ]),
    now: table("Programa Taller Aula Estado", [
      "Cerámica Aula 2 Cancelado",
      "Pintura Aula 5 Confirmado",
      "Danza Aula 1 Cancelado",
    ]),
    steps: [
      clickIn("Cerámica Aula 2 Confirmado", "Editar"),
      choose("Estado", "Cancelado"),
      click("Guardar"),
      clickIn("Pintura Aula 3 Confirmado", "Editar"),
      choose("Aula", "Aula 5"),
      click("Guardar"),
    ],
    wrong: [
      {
        name: "only the room",
        now: table("Programa Taller Aula Estado", [
          "Cerámica Aula 2 Confirmado",
          "Pintura Aula 5 Confirmado",
          "Danza Aula 1 Cancelado",
        ]),
        steps: [
          clickIn("Pintura Aula 3 Confirmado", "Editar"),
          choose("Aula", "Aula 5"),
          click("Guardar"),
        ],
      },
    ],
  },
  {
    name: "members, French: no longer in the team, new number",
    task: "Chloé ne fait plus partie de l'équipe et Hugo a un nouveau numéro, le 06 11 22 33 44. Mets la liste à jour.",
    start: table("Équipe Nom Téléphone Statut", [
      "Chloé 06 55 44 33 22 Active",
      "Hugo 06 99 88 77 66 Actif",
      "Inès 06 12 12 12 12 Partie",
    ]),
    now: table("Enregistré Équipe Nom Téléphone Statut", [
      "Chloé 06 55 44 33 22 Partie",
      "Hugo 06 11 22 33 44 Actif",
      "Inès 06 12 12 12 12 Partie",
    ]),
    steps: [
      clickIn("Chloé 06 55 44 33 22 Active", "Modifier"),
      choose("Statut", "Partie"),
      click("Enregistrer"),
      clickIn("Hugo 06 99 88 77 66 Actif", "Modifier"),
      fill("Téléphone", "06 11 22 33 44"),
      click("Enregistrer"),
    ],
    wrong: [
      {
        name: "only the number",
        now: table("Enregistré Équipe Nom Téléphone Statut", [
          "Chloé 06 55 44 33 22 Active",
          "Hugo 06 11 22 33 44 Actif",
          "Inès 06 12 12 12 12 Partie",
        ]),
        steps: [
          clickIn("Hugo 06 99 88 77 66 Actif", "Modifier"),
          fill("Téléphone", "06 11 22 33 44"),
          click("Enregistrer"),
        ],
      },
    ],
  },
  {
    name: "stock, English: gone, and a price",
    task: "The walnut shelf now costs 129 and is no longer available. Please correct our catalogue.",
    start: table("Catalogue", ["Oak shelf $99 In stock", "Walnut shelf $119 In stock"]),
    now: table("Item updated Catalogue", ["Oak shelf $99 In stock", "Walnut shelf $129 Sold out"]),
    steps: [
      clickIn("Walnut shelf $119 In stock"),
      fill("Price", "129"),
      choose("Availability", "Sold out"),
      click("Update"),
    ],
    wrong: [
      {
        name: "still in stock",
        now: table("Item updated Catalogue", [
          "Oak shelf $99 In stock",
          "Walnut shelf $129 In stock",
        ]),
        steps: [clickIn("Walnut shelf $119 In stock"), fill("Price", "129"), click("Update")],
      },
    ],
  },
  {
    name: "booking, English: remarks that ask for nothing",
    task: "My sister has moved to Leeds and I have already packed, so book me a single ticket from York to Leeds on 9 May.",
    start: "Trains From To Date Single Return Search",
    now: "Booking confirmed York to Leeds Sunday 9 May Single 1 adult $18.40",
    steps: [
      fill("From", "York"),
      fill("To", "Leeds"),
      fill("Date", "2027-05-09"),
      click("Single"),
      click("Search"),
      click("Book"),
    ],
    wrong: [
      {
        name: "return ticket",
        now: "Booking confirmed York to Leeds Sunday 9 May Return 1 adult $33.10",
        steps: [
          fill("From", "York"),
          fill("To", "Leeds"),
          fill("Date", "2027-05-09"),
          click("Return"),
          click("Search"),
          click("Book"),
        ],
      },
    ],
  },
  {
    name: "parcel, Dutch: already delivered, the reason for a message",
    task: "Het pakket van Joost is al bezorgd, dus zet de herinnering voor Joost uit.",
    start: table("Herinneringen", ["Joost pakket Aan", "Fenna tandarts Aan"], "Wijzigen"),
    now: table("Herinneringen", ["Joost pakket Uit", "Fenna tandarts Aan"], "Wijzigen"),
    steps: [clickIn("Joost pakket Aan", "Wijzigen"), click("Uitzetten")],
    wrong: [
      {
        name: "the other reminder",
        now: table("Herinneringen", ["Joost pakket Aan", "Fenna tandarts Uit"], "Wijzigen"),
        steps: [clickIn("Fenna tandarts Aan", "Wijzigen"), click("Uitzetten")],
      },
    ],
  },
];
