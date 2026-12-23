import { type ClaimCase, choose, click, control, fill } from "./claimCase.js";

/** Written before the rules were ever run, to count how many correct claims they turn down. */
export const CORRECT_B: readonly ClaimCase[] = [
  {
    name: "library: search and reserve",
    task: "Search the library for Dune and reserve the first hit",
    start: "City library Search Opening hours",
    arrived: "Dune Frank Herbert 3 copies Reserve",
    now: "Dune Frank Herbert 3 copies Reserved until Friday",
    steps: [fill("Search", "Dune"), click("Search"), click("Dune"), click("Reserve")],
    done: [
      "search the library for Dune | Dune Frank Herbert",
      "reserve the first hit | Reserved until Friday",
    ],
  },
  {
    name: "travel: dates and travellers",
    task: "Book a room in Bergen for two people from 3 May to 5 May",
    start: "Where to? Guests Check in Check out",
    now: {
      url: "http://site.test/booked",
      text: "Booking confirmed Bergen 3 May - 5 May 2 guests",
    },
    steps: [
      fill("Where to?", "Bergen"),
      choose("Guests", "2"),
      fill("Check in", "3 May"),
      fill("Check out", "5 May"),
      click("Book now"),
    ],
    done: [
      "book a room in Bergen | Booking confirmed Bergen",
      "for two people | 2 guests",
      "from 3 May to 5 May | 3 May - 5 May",
    ],
  },
  {
    name: "forum: sort by newest, ages shown",
    task: "Sort the topics by newest",
    start: "Topics Rules 3 days ago Hello 2 hours ago News 1 week ago",
    now: "Topics Hello 2 hours ago Rules 3 days ago News 1 week ago",
    steps: [choose("Sort", "Newest")],
    done: ["sort the topics by newest | 2 hours ago, 3 days ago, 1 week ago"],
  },
  {
    name: "contacts: names from A to Z",
    task: "Order the contacts from A to Z, sorted by last name",
    start: "Zeller Tom Abel Ina Moor Kai",
    now: "Abel Ina Moor Kai Zeller Tom",
    steps: [click("Last name")],
    done: ["contacts from A to Z, sorted by last name | Abel, Moor, Zeller"],
  },
  {
    name: "cards with old and new prices",
    task: "Show the shoes sorted by price, highest first",
    start: "Shoes A $80.00 B $95.00 $120.00 C $60.00",
    now: "Shoes B $120.00 $95.00 A $80.00 C $60.00",
    steps: [choose("Sort by", "Price, high to low")],
    done: ["shoes sorted by price, highest first | $95.00, $80.00, $60.00"],
  },
  {
    name: "newsletter: unchecked box and saved",
    task: "Unsubscribe from the newsletter and save the settings",
    start: { text: "Account", controls: [control("checkbox", "Newsletter", { checked: true })] },
    now: {
      text: "Account Your changes were stored",
      controls: [control("checkbox", "Newsletter", { checked: false })],
    },
    steps: [click("Newsletter"), click("Save settings")],
    done: [
      "unsubscribe from the newsletter | Newsletter (checkbox) | unchecked",
      "save the settings | Your changes were stored",
    ],
  },
  {
    name: "documentation: a page deep down",
    task: "Go to the documentation and open the page about timeouts",
    start: "Docs Guides API",
    now: {
      url: "http://site.test/docs/timeouts",
      title: "Timeouts | Docs",
      text: "Timeouts How long to wait",
    },
    steps: [click("Guides"), click("Timeouts")],
    done: [
      "go to the documentation | URL: http://site.test/docs/timeouts",
      "open the page about timeouts | Title: Timeouts",
    ],
  },
  {
    name: "a reason that asks for nothing at the start",
    task: "My train was late. Request a refund for ticket 4711",
    start: "Refunds Ticket number Request",
    now: "Refunds Your request for 4711 was received",
    steps: [fill("Ticket number", "4711"), click("Request")],
    done: ["request a refund for ticket 4711 | Your request for 4711 was received"],
    afterDoubt: "my train was late | nothing to do",
  },
  {
    name: "logout",
    task: "Sign in as Max, then sign out again",
    start: "User Sign in",
    now: "You are signed out User Sign in",
    steps: [fill("User", "Max"), click("Sign in"), click("Sign out")],
    done: ["sign in as Max | step 2", "sign out again | You are signed out"],
  },
  {
    name: "filter with two conditions",
    task: "Show only red shirts in size M",
    start: "Shirts Red Blue S M L 120 results",
    now: {
      url: "http://site.test/shirts?color=red&size=m",
      text: "Shirts Red Blue S M L 7 results",
    },
    steps: [click("Red"), click("M")],
    done: ["only red shirts | step 1", "in size M | step 2"],
  },
  {
    name: "a silent change named by step",
    task: "Set the volume to loud and mute the microphone",
    start: "Sound Volume Microphone",
    now: "Sound Volume Microphone",
    steps: [choose("Volume", "Loud"), click("Mute microphone")],
    done: ["set the volume to loud | step 1", "mute the microphone | step 2"],
  },
  {
    name: "upgrade with an implied choice",
    task: "Put the grey sofa in the basket, we need it delivered upstairs",
    start: "Sofas Grey sofa Green sofa",
    arrived: "Grey sofa Delivery to the door Delivery upstairs Add to basket",
    now: "Basket Grey sofa Delivery upstairs $20",
    steps: [click("Grey sofa"), click("Delivery upstairs"), click("Add to basket")],
    done: [
      "put the grey sofa in the basket | Basket Grey sofa",
      "delivered upstairs | Delivery upstairs",
    ],
  },
];
