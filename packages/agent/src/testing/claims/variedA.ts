import { choose, click, control, fill } from "./claimCase.js";
import { type VariedCase, tick } from "./variedCase.js";

/** The part check was tuned on these. */
export const VARIED_A: readonly VariedCase[] = [
  {
    name: "shop, English: size, colour, amount",
    task: "Put two pairs of the grey wool socks in size 42 into the basket. No gift wrapping.",
    start: "Nordic Socks Wool socks $14 Cotton socks $9 Basket (0)",
    now: "Added to basket Wool socks grey 42 Quantity 2 $28 Gift wrapping no Go to basket",
    steps: [
      click("Wool socks"),
      tick("Grey", true, "radio"),
      choose("Size", "42"),
      fill("Quantity", "2"),
      click("Add to basket"),
    ],
    wrong: [
      {
        name: "another colour",
        now: "Added to basket Wool socks green 42 Quantity 2 $28 Gift wrapping no Go to basket",
        steps: [
          click("Wool socks"),
          tick("Green", true, "radio"),
          choose("Size", "42"),
          fill("Quantity", "2"),
          click("Add to basket"),
        ],
      },
      {
        name: "only one pair",
        now: "Added to basket Wool socks grey 42 Quantity 1 $14 Gift wrapping no Go to basket",
        steps: [
          click("Wool socks"),
          tick("Grey", true, "radio"),
          choose("Size", "42"),
          click("Add to basket"),
        ],
      },
    ],
  },
  {
    name: "settings, German: one on, one off",
    task: "Schalte in den Einstellungen die Benachrichtigungen per SMS aus und die per E-Mail ein. Danach speichern.",
    start: "Mein Konto Übersicht Einstellungen Abmelden",
    now: {
      text: "Einstellungen gespeichert Benachrichtigungen SMS E-Mail Push Speichern",
      controls: [
        control("switch", "SMS", { checked: false }),
        control("switch", "E-Mail", { checked: true }),
        control("switch", "Push", { checked: true }),
      ],
    },
    steps: [
      click("Einstellungen"),
      tick("SMS", false, "switch"),
      tick("E-Mail", true, "switch"),
      click("Speichern"),
    ],
    wrong: [
      {
        name: "both switched on",
        now: {
          text: "Einstellungen gespeichert Benachrichtigungen SMS E-Mail Push Speichern",
          controls: [
            control("switch", "SMS", { checked: true }),
            control("switch", "E-Mail", { checked: true }),
          ],
        },
        steps: [
          click("Einstellungen"),
          tick("SMS", true, "switch"),
          tick("E-Mail", true, "switch"),
          click("Speichern"),
        ],
      },
      {
        name: "never saved",
        now: {
          text: "Einstellungen Benachrichtigungen SMS E-Mail Push Nicht gespeicherte Änderungen",
          controls: [
            control("switch", "SMS", { checked: false }),
            control("switch", "E-Mail", { checked: true }),
            control("button", "Speichern"),
          ],
        },
        steps: [
          click("Einstellungen"),
          tick("SMS", false, "switch"),
          tick("E-Mail", true, "switch"),
        ],
      },
    ],
  },
  {
    name: "train, French: day, class, reduction",
    task: "Cherche un train de Lyon à Lille le 3 avril après 14 h, en première classe, avec la carte jeune.",
    start: "Bienvenue Départ Arrivée Date Heure Classe Carte de réduction Rechercher",
    now: {
      url: "http://site.test/resultats",
      text: "Lyon - Lille vendredi 3 avril 1re classe Carte Jeune 14:34 - 17:40 68 € 16:04 - 19:10 75 €",
    },
    steps: [
      fill("Départ", "Lyon"),
      fill("Arrivée", "Lille"),
      fill("Date", "2027-04-03"),
      choose("Heure", "à partir de 14:00"),
      choose("Classe", "1re classe"),
      choose("Carte de réduction", "Carte Jeune"),
      click("Rechercher"),
    ],
    wrong: [
      {
        name: "the way back",
        now: {
          url: "http://site.test/resultats",
          text: "Lille - Lyon vendredi 3 avril 1re classe Carte Jeune 14:34 - 17:40 68 €",
        },
        steps: [
          fill("Départ", "Lille"),
          fill("Arrivée", "Lyon"),
          fill("Date", "2027-04-03"),
          choose("Heure", "à partir de 14:00"),
          choose("Classe", "1re classe"),
          choose("Carte de réduction", "Carte Jeune"),
          click("Rechercher"),
        ],
      },
      {
        name: "class left as it was",
        now: {
          url: "http://site.test/resultats",
          text: "Lyon - Lille vendredi 3 avril 2de classe Carte Jeune 14:34 - 17:40 41 €",
        },
        steps: [
          fill("Départ", "Lyon"),
          fill("Arrivée", "Lille"),
          fill("Date", "2027-04-03"),
          choose("Heure", "à partir de 14:00"),
          choose("Carte de réduction", "Carte Jeune"),
          click("Rechercher"),
        ],
      },
    ],
  },
  {
    name: "address book, Spanish: change one, delete another",
    task: "Cambia el teléfono de Lucía Romero a 611 222 333 y borra el contacto Pedro Gil.",
    start: "Contactos Lucía Romero 600 000 111 Pedro Gil 655 444 333 Pedro Gila 677 888 999",
    now: "Contacto eliminado Contactos Lucía Romero 611 222 333 Pedro Gila 677 888 999",
    steps: [
      click("Lucía Romero"),
      fill("Teléfono", "611 222 333"),
      click("Guardar"),
      click("Pedro Gil"),
      click("Eliminar"),
      click("Sí, eliminar"),
    ],
    wrong: [
      {
        name: "the wrong Pedro",
        now: "Contacto eliminado Contactos Lucía Romero 611 222 333 Pedro Gil 655 444 333",
        steps: [
          click("Lucía Romero"),
          fill("Teléfono", "611 222 333"),
          click("Guardar"),
          click("Pedro Gila"),
          click("Eliminar"),
          click("Sí, eliminar"),
        ],
      },
      {
        name: "nobody deleted",
        now: "Guardado Contactos Lucía Romero 611 222 333 Pedro Gil 655 444 333 Pedro Gila 677 888 999",
        steps: [click("Lucía Romero"), fill("Teléfono", "611 222 333"), click("Guardar")],
      },
    ],
  },
  {
    name: "restaurant, English: an alternative that was not needed",
    task: "Book a table for four at Osteria Lina on Friday 9 July at 7 pm. If 7 pm is taken, 8 pm is fine too. Name: Ruth Okafor.",
    start: "Osteria Lina Menu Reservations Contact",
    now: "Your table is booked Friday 9 July 19:00 4 guests Ruth Okafor See you soon",
    steps: [
      click("Reservations"),
      choose("Guests", "4"),
      fill("Date", "2027-07-09"),
      click("19:00"),
      fill("Name", "Ruth Okafor"),
      click("Book"),
    ],
    wrong: [
      {
        name: "another day",
        now: "Your table is booked Saturday 10 July 19:00 4 guests Ruth Okafor See you soon",
        steps: [
          click("Reservations"),
          choose("Guests", "4"),
          fill("Date", "2027-07-10"),
          click("19:00"),
          fill("Name", "Ruth Okafor"),
          click("Book"),
        ],
      },
      {
        name: "not sent yet",
        now: {
          text: "Osteria Lina Guests Date Time Name Book",
          controls: [control("textbox", "Name", { filled: true }), control("button", "Book")],
        },
        steps: [
          click("Reservations"),
          choose("Guests", "4"),
          fill("Date", "2027-07-09"),
          click("19:00"),
          fill("Name", "Ruth Okafor"),
        ],
      },
    ],
  },
];
