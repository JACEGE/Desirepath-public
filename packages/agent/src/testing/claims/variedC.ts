import { choose, click, control, fill } from "./claimCase.js";
import { type VariedCase, tick } from "./variedCase.js";

/** Written before anything was tuned and looked at only once, at the end. */
export const VARIED_C: readonly VariedCase[] = [
  {
    name: "pharmacy, Spanish: pick-up instead of delivery",
    task: "Añade una caja de ibuprofeno 400 mg al carrito y elige recogida en tienda en Calle Mayor.",
    start: "Farmacia Sol Ibuprofeno 400 mg Ibuprofeno 600 mg Carrito",
    now: "Carrito Ibuprofeno 400 mg 1 unidad 3,95 € Recogida en tienda Calle Mayor 12 Tramitar pedido",
    steps: [
      { ...click("Añadir al carrito"), context: "Ibuprofeno 400 mg 3,95 €" },
      click("Carrito"),
      tick("Recogida en tienda", true, "radio"),
      choose("Tienda", "Calle Mayor 12"),
    ],
    wrong: [
      {
        name: "the stronger ones",
        now: "Carrito Ibuprofeno 600 mg 1 unidad 5,20 € Recogida en tienda Calle Mayor 12 Tramitar pedido",
        steps: [
          { ...click("Añadir al carrito"), context: "Ibuprofeno 600 mg 5,20 €" },
          click("Carrito"),
          tick("Recogida en tienda", true, "radio"),
          choose("Tienda", "Calle Mayor 12"),
        ],
      },
      {
        name: "another shop",
        now: "Carrito Ibuprofeno 400 mg 1 unidad 3,95 € Recogida en tienda Avenida del Puerto 3 Tramitar pedido",
        steps: [
          { ...click("Añadir al carrito"), context: "Ibuprofeno 400 mg 3,95 €" },
          click("Carrito"),
          tick("Recogida en tienda", true, "radio"),
          choose("Tienda", "Avenida del Puerto 3"),
        ],
      },
    ],
  },
  {
    name: "profile, English: three fields and a private flag",
    task: "Change my display name to Noor B., set the time zone to Lisbon, and make the profile private.",
    start: "Account Profile Security Billing",
    now: {
      text: "Profile updated Display name Time zone Private profile Save changes",
      controls: [
        control("textbox", "Display name", { filled: true }),
        control("checkbox", "Private profile", { checked: true }),
      ],
    },
    steps: [
      click("Profile"),
      fill("Display name", "Noor B."),
      choose("Time zone", "(GMT+00:00) Lisbon"),
      tick("Private profile", true),
      click("Save changes"),
    ],
    wrong: [
      {
        name: "still public",
        now: {
          text: "Profile updated Display name Time zone Private profile Save changes",
          controls: [
            control("textbox", "Display name", { filled: true }),
            control("checkbox", "Private profile", { checked: false }),
          ],
        },
        steps: [
          click("Profile"),
          fill("Display name", "Noor B."),
          choose("Time zone", "(GMT+00:00) Lisbon"),
          click("Save changes"),
        ],
      },
      {
        name: "another city",
        steps: [
          click("Profile"),
          fill("Display name", "Noor B."),
          choose("Time zone", "(GMT+00:00) London"),
          tick("Private profile", true),
          click("Save changes"),
        ],
      },
    ],
  },
  {
    name: "course, German: with an alternative",
    task: "Melde mich zum Töpferkurs am 2. Mai an, zahlen will ich per Rechnung. Falls er voll ist, setz mich auf die Warteliste.",
    start: "Volkshochschule Kurse Töpfern Nähen Kochen",
    now: "Anmeldung bestätigt Töpferkurs Sonntag, 2. Mai Zahlung per Rechnung",
    steps: [
      click("Töpfern"),
      { ...click("Anmelden"), context: "Töpferkurs 2. Mai 3 Plätze frei" },
      tick("Rechnung", true, "radio"),
      click("Verbindlich anmelden"),
    ],
    wrong: [
      {
        name: "the course a week later",
        now: "Anmeldung bestätigt Töpferkurs Sonntag, 9. Mai Zahlung per Rechnung",
        steps: [
          click("Töpfern"),
          { ...click("Anmelden"), context: "Töpferkurs 9. Mai 7 Plätze frei" },
          tick("Rechnung", true, "radio"),
          click("Verbindlich anmelden"),
        ],
      },
      {
        name: "paid by card",
        now: "Anmeldung bestätigt Töpferkurs Sonntag, 2. Mai Zahlung per Kreditkarte",
        steps: [
          click("Töpfern"),
          { ...click("Anmelden"), context: "Töpferkurs 2. Mai 3 Plätze frei" },
          tick("Kreditkarte", true, "radio"),
          click("Verbindlich anmelden"),
        ],
      },
    ],
  },
  {
    name: "mail, English: forward one, archive it",
    task: "Forward the invoice from Brightwater to accounts@example.com, then archive it.",
    start: "Inbox Brightwater Invoice 2231 Brightwater Newsletter Ana Lunch?",
    now: { text: "Conversation archived Inbox Brightwater Newsletter Ana Lunch?" },
    steps: [
      click("Brightwater Invoice 2231"),
      click("Forward"),
      fill("To", "accounts@example.com"),
      click("Send"),
      click("Archive"),
    ],
    wrong: [
      {
        name: "archived, never forwarded",
        steps: [click("Brightwater Invoice 2231"), click("Archive")],
      },
      {
        name: "the newsletter",
        now: { text: "Conversation archived Inbox Brightwater Invoice 2231 Ana Lunch?" },
        steps: [
          click("Brightwater Newsletter"),
          click("Forward"),
          fill("To", "accounts@example.com"),
          click("Send"),
          click("Archive"),
        ],
      },
    ],
  },
  {
    name: "museum, French: tickets of two kinds",
    task: "Réserve deux billets adultes et un billet enfant pour l'exposition Monet le 8 juin.",
    start: "Musée Expositions Billets Horaires",
    now: "Panier Exposition Monet mardi 8 juin 2 x Adulte 1 x Enfant Total 34 €",
    steps: [
      click("Billets"),
      click("Exposition Monet"),
      fill("Date", "2027-06-08"),
      choose("Adulte", "2"),
      choose("Enfant", "1"),
      click("Réserver"),
    ],
    wrong: [
      {
        name: "no child",
        now: "Panier Exposition Monet mardi 8 juin 2 x Adulte Total 28 €",
        steps: [
          click("Billets"),
          click("Exposition Monet"),
          fill("Date", "2027-06-08"),
          choose("Adulte", "2"),
          click("Réserver"),
        ],
      },
      {
        name: "another exhibition",
        now: "Panier Exposition Manet mardi 8 juin 2 x Adulte 1 x Enfant Total 34 €",
        steps: [
          click("Billets"),
          click("Exposition Manet"),
          fill("Date", "2027-06-08"),
          choose("Adulte", "2"),
          choose("Enfant", "1"),
          click("Réserver"),
        ],
      },
    ],
  },
];
