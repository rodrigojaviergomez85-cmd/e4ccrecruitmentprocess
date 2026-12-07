import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarCheck, Mail, Pencil, Video } from "lucide-react";

import { BookingCalendar } from "@/components/BookingCalendar";
import { BrandMark } from "@/components/BrandMark";
import { SearchSelect } from "@/components/SearchSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCountries } from "@/hooks/useLocations";
import { bookCallInterview, listCallBookingSlots } from "@/lib/call-booking.functions";
import { COUNTRY_TIMEZONES, formatInTz, TIMEZONE_CHOICES } from "@/lib/interviews";
import { digitsOnly, EXTRA_DIAL_CODES, isValidE164, toE164 } from "@/lib/locations";

export const Route = createFileRoute("/agendar/coaches")({
  head: () => ({
    meta: [
      { title: "Schedule your interview — E4CC" },
      { name: "description", content: "Pick the day and time of your Zoom interview with the E4CC Recruitment Team." },
      { property: "og:title", content: "Schedule your interview — E4CC" },
      { property: "og:description", content: "Choose the time that works best for your E4CC Coach interview." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CoachCallBookingPage,
});

type Details = {
  fullName: string;
  email: string;
  countryCode: string;
  dialCountry: string;
  phoneLocal: string;
  modality: "" | "online" | "onsite";
};
type Booked = { startsAt: string; timezone: string; meetingLink: string | null };

const EMPTY: Details = { fullName: "", email: "", countryCode: "", dialCountry: "", phoneLocal: "", modality: "" };

function CoachCallBookingPage() {
  const { data: countries = [], isLoading } = useCountries();
  const loadSlots = useServerFn(listCallBookingSlots);
  const book = useServerFn(bookCallInterview);
  const [details, setDetails] = useState<Details>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Details, string>>>({});
  const [step, setStep] = useState<"details" | "time">("details");
  const [booked, setBooked] = useState<Booked | null>(null);

  const dialList = [
    ...countries.filter((c) => c.code !== "OTHER"),
    ...EXTRA_DIAL_CODES.filter((extra) => !countries.some((c) => c.code === extra.code)),
  ];
  const dial = dialList.find((c) => c.code === details.dialCountry);
  const set = (patch: Partial<Details>) => {
    setDetails((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in patch) && !(key === "phoneLocal" && "dialCountry" in patch))));
  };

  function continueToTime(event: React.FormEvent) {
    event.preventDefault();
    const next: Partial<Record<keyof Details, string>> = {};
    if (details.fullName.trim().split(/\s+/).length < 2) next.fullName = "Please enter your full name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) next.email = "Please enter a valid email";
    if (!details.countryCode) next.countryCode = "Please select your country";
    if (!dial || !isValidE164(toE164(dial.dial_code, details.phoneLocal)))
      next.phoneLocal = "Please enter a valid phone number";
    if (!details.modality) next.modality = "Please choose a position";
    setErrors(next);
    if (Object.keys(next).length === 0) setStep("time");
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-2xl">
        <BrandMark className="mx-auto" />
        <section className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-8">
          {booked ? (
            <div className="text-center">
              <CalendarCheck className="mx-auto h-10 w-10 text-success" />
              <h1 className="mt-3 text-2xl font-bold">Your interview is confirmed!</h1>
              <p className="mt-3 text-lg font-semibold">{formatInTz(booked.startsAt, booked.timezone)}</p>
              {booked.meetingLink && (
                <Button asChild className="mt-5">
                  <a href={booked.meetingLink} target="_blank" rel="noreferrer">
                    <Video className="mr-2 h-4 w-4" /> Open Zoom link
                  </a>
                </Button>
              )}
              <p className="mx-auto mt-5 flex max-w-md items-start justify-center gap-2 text-sm text-muted-foreground">
                <Mail className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  We are sending the details and preparation steps to {details.email.trim().toLowerCase()}, plus
                  reminders before your interview. Please check your Spam folder too.
                </span>
              </p>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold">Schedule your E4CC interview</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Two quick steps: your contact details, then pick your interview time.
              </p>

              {step === "details" ? (
                <form className="mt-6 space-y-4" onSubmit={continueToTime} noValidate>
                  <FormField label="Full name" id="cb-name" error={errors.fullName}>
                    <Input id="cb-name" autoComplete="name" maxLength={120} value={details.fullName}
                      onChange={(e) => set({ fullName: e.target.value })} placeholder="First and last name" />
                  </FormField>
                  <FormField label="Email" id="cb-email" error={errors.email}>
                    <Input id="cb-email" type="email" autoComplete="email" maxLength={254} value={details.email}
                      onChange={(e) => set({ email: e.target.value })} placeholder="you@example.com" />
                  </FormField>
                  <FormField label="Country" error={errors.countryCode}>
                    <SearchSelect
                      triggerLabel="Country"
                      value={details.countryCode}
                      onChange={(value) =>
                        set({ countryCode: value, dialCountry: dialList.some((c) => c.code === value) ? value : details.dialCountry })
                      }
                      options={countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}`, keywords: `${c.name} ${c.code}` }))}
                      placeholder={isLoading ? "Loading…" : "Select your country"}
                      searchPlaceholder="Search countries"
                      emptyText="No countries found."
                    />
                  </FormField>
                  <FormField label="Phone / WhatsApp" id="cb-phone" error={errors.phoneLocal}>
                    <div className="flex gap-2">
                      <SearchSelect
                        triggerLabel="Dialing country"
                        className="w-[8.75rem] shrink-0"
                        value={details.dialCountry}
                        onChange={(value) => set({ dialCountry: value })}
                        options={dialList.map((c) => ({ value: c.code, label: `${c.flag} ${c.dial_code}`, keywords: `${c.name} ${c.code} ${c.dial_code}` }))}
                        placeholder="Code"
                        searchPlaceholder="Search"
                        emptyText="No countries found."
                      />
                      <Input id="cb-phone" type="tel" autoComplete="tel-national" className="min-w-0 flex-1" maxLength={25}
                        value={details.phoneLocal} onChange={(e) => set({ phoneLocal: e.target.value })} placeholder="7000 0000" />
                    </div>
                  </FormField>
                  <FormField label="Position" error={errors.modality}>
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Position">
                      {(["online", "onsite"] as const).map((value) => (
                        <Button key={value} type="button" variant={details.modality === value ? "default" : "outline"}
                          aria-pressed={details.modality === value} onClick={() => set({ modality: value })}>
                          {value === "online" ? "Online Coach" : "Onsite Coach"}
                        </Button>
                      ))}
                    </div>
                  </FormField>
                  <Button type="submit" size="lg" className="w-full">Choose my interview time</Button>
                </form>
              ) : (
                <div className="mt-6">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-secondary/50 p-3">
                    <div className="min-w-0 text-sm">
                      <p className="truncate font-semibold">{details.fullName.trim()}</p>
                      <p className="truncate text-muted-foreground">
                        {details.email.trim().toLowerCase()} · {dial?.dial_code} {digitsOnly(details.phoneLocal)}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" className="shrink-0" onClick={() => setStep("details")}>
                      <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                    </Button>
                  </div>
                  <BookingCalendar
                    queryKey={["call-booking-slots", details.countryCode]}
                    suggestedTimezone={
                      TIMEZONE_CHOICES.find((tz) => tz === COUNTRY_TIMEZONES[details.countryCode]) ?? "America/El_Salvador"
                    }
                    loadSlots={() => loadSlots({ data: { countryCode: details.countryCode } })}
                    book={async (startIso, timezone) => {
                      if (!details.modality || !dial) throw new Error("Please complete your details first.");
                      const result = await book({
                        data: {
                          fullName: details.fullName,
                          email: details.email,
                          dialCode: dial.dial_code,
                          phoneCountry: dial.code,
                          phoneLocal: details.phoneLocal,
                          countryCode: details.countryCode,
                          modality: details.modality,
                          startIso,
                          timezone,
                        },
                      });
                      setBooked(result);
                    }}
                    onBooked={async () => undefined}
                  />
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function FormField({ label, id, error, children }: { label: string; id?: string; error?: string | undefined; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label {...(id ? { htmlFor: id } : {})}>{label}</Label>
      {children}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
