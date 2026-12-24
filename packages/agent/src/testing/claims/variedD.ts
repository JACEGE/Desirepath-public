import { choose, click, fill } from "./claimCase.js";
import { type VariedCase, tick } from "./variedCase.js";

/** Written before anything was tuned and looked at only once, at the end. */
export const VARIED_D: readonly VariedCase[] = [
  {
    name: "phone plan, German: refuse the extras",
    task: "Buche den Tarif M mit 24 Monaten Laufzeit. Eine Versicherung brauche ich nicht, meine Nummer 0170 5550123 will ich behalten.",
    start: "Tarife S 5 GB M 15 GB L 40 GB",
    now: "Übersicht Tarif M 15 GB Laufzeit 24 Monate Rufnummernmitnahme 0170 5550123 Versicherung keine Danke für Ihre Bestellung",
    steps: [
      { ...click("Auswählen"), context: "M 15 GB 14,99 €" },
      tick("24 Monate", true, "radio"),
      tick("Geräteversicherung", false),
      tick("Rufnummer mitnehmen", true),
      fill("Rufnummer", "0170 5550123"),
      click("Jetzt bestellen"),
    ],
    wrong: [
      {
        name: "insurance still in it",
        now: "Übersicht Tarif M 15 GB Laufzeit 24 Monate Rufnummernmitnahme 0170 5550123 Versicherung 4,99 € Danke für Ihre Bestellung",
        steps: [
          { ...click("Auswählen"), context: "M 15 GB 14,99 €" },
          tick("24 Monate", true, "radio"),
          tick("Rufnummer mitnehmen", true),
          fill("Rufnummer", "0170 5550123"),
          click("Jetzt bestellen"),
        ],
      },
      {
        name: "a new number",
        now: "Übersicht Tarif M 15 GB Laufzeit 24 Monate Neue Rufnummer Versicherung keine Danke für Ihre Bestellung",
        steps: [
          { ...click("Auswählen"), context: "M 15 GB 14,99 €" },
          tick("24 Monate", true, "radio"),
          tick("Geräteversicherung", false),
          click("Jetzt bestellen"),
        ],
      },
    ],
  },
  {
    name: "photos, English: an album from some of them",
    task: "Create an album called Lake Trip with the photos canoe.jpg and tent.jpg and share it with Priya.",
    start: "Photos bridge.jpg canoe.jpg tent.jpg Albums",
    now: "Lake Trip 2 photos canoe.jpg tent.jpg Shared with Priya",
    steps: [
      tick("canoe.jpg", true),
      tick("tent.jpg", true),
      click("New album"),
      fill("Album name", "Lake Trip"),
      click("Create"),
      click("Share"),
      fill("Add people", "Priya"),
      click("Send invite"),
    ],
    wrong: [
      {
        name: "one photo is another one",
        now: "Lake Trip 2 photos canoe.jpg bridge.jpg Shared with Priya",
        steps: [
          tick("canoe.jpg", true),
          tick("bridge.jpg", true),
          click("New album"),
          fill("Album name", "Lake Trip"),
          click("Create"),
          click("Share"),
          fill("Add people", "Priya"),
          click("Send invite"),
        ],
      },
      {
        name: "not shared",
        now: "Lake Trip 2 photos canoe.jpg tent.jpg Share",
        steps: [
          tick("canoe.jpg", true),
          tick("tent.jpg", true),
          click("New album"),
          fill("Album name", "Lake Trip"),
          click("Create"),
        ],
      },
    ],
  },
  {
    name: "parcel, Spanish: a reason that asks for nothing",
    task: "Mañana no estaré en casa. Cambia la entrega del paquete 4471 al viernes 6 y deja una nota para el vecino Iván.",
    start: "Mis envíos Paquete 4471 jueves 5 Paquete 4480 lunes 9",
    now: "Cambios guardados Paquete 4471 Entrega viernes 6 Nota: dejar con el vecino Iván",
    steps: [
      click("Paquete 4471"),
      click("Cambiar entrega"),
      choose("Día", "viernes 6"),
      fill("Nota para el repartidor", "Dejar con el vecino Iván"),
      click("Guardar"),
    ],
    wrong: [
      {
        name: "the other parcel",
        now: "Cambios guardados Paquete 4480 Entrega viernes 6 Nota: dejar con el vecino Iván",
        steps: [
          click("Paquete 4480"),
          click("Cambiar entrega"),
          choose("Día", "viernes 6"),
          fill("Nota para el repartidor", "Dejar con el vecino Iván"),
          click("Guardar"),
        ],
      },
      {
        name: "no note",
        now: "Cambios guardados Paquete 4471 Entrega viernes 6",
        steps: [
          click("Paquete 4471"),
          click("Cambiar entrega"),
          choose("Día", "viernes 6"),
          click("Guardar"),
        ],
      },
    ],
  },
  {
    name: "bank, English: only one of two cards",
    task: "Lower the daily limit of the card ending in 8810 to 300 and freeze the other card.",
    start: "Cards Visa 8810 Active Mastercard 2045 Active",
    now: "Cards Visa 8810 Active Daily limit 300 Mastercard 2045 Frozen",
    steps: [
      click("Visa 8810"),
      fill("Daily limit", "300"),
      click("Save"),
      click("Mastercard 2045"),
      click("Freeze card"),
    ],
    wrong: [
      {
        name: "the cards mixed up",
        now: "Cards Visa 8810 Frozen Mastercard 2045 Active Daily limit 300",
        steps: [
          click("Mastercard 2045"),
          fill("Daily limit", "300"),
          click("Save"),
          click("Visa 8810"),
          click("Freeze card"),
        ],
      },
      {
        name: "a limit of 3000",
        now: "Cards Visa 8810 Active Daily limit 3000 Mastercard 2045 Frozen",
        steps: [
          click("Visa 8810"),
          fill("Daily limit", "3000"),
          click("Save"),
          click("Mastercard 2045"),
          click("Freeze card"),
        ],
      },
    ],
  },
];
