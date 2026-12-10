import { test, expect } from "bun:test";
import { bookingScreeningCandidate, bookingScreeningCv } from "./admon-booking-screening.ts";
const booking = { id: "booking", lead_id: "lead", email: "person@test.com", phone: "+50588085753" };
test("agenda opens the source-linked file instead of creating another", () => {
  expect(bookingScreeningCandidate(booking, [{ id: "file", source_lead_id: "lead", email: "", phone: "" }])?.id).toBe("file");
});
test("agenda reuses a file with a formatted phone", () => {
  expect(bookingScreeningCandidate({ ...booking, lead_id: null }, [{ id: "file", email: "", phone: "+505 8808-5753" }])?.id).toBe("file");
});
test("CV is brought from Leads when no CV is saved", () => {
  expect(bookingScreeningCv("", "https://drive.google.com/file/d/cv")).toBe("https://drive.google.com/file/d/cv");
});
test("bringing a CV never overwrites the saved CV", () => {
  expect(bookingScreeningCv("https://example.com/current.pdf", "https://example.com/old.pdf")).toBe("https://example.com/current.pdf");
});