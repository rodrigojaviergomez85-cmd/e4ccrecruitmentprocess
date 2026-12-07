import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Public by design: the recruiter shares this link by phone. Returns only open times. */
export const listCallBookingSlots = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) =>
    z.object({ countryCode: z.string().trim().min(2).max(10).nullable() }).parse(v),
  )
  .handler(async ({ data }) => {
    const { callBookingSlots } = await import("./call-booking.server");
    return callBookingSlots(data.countryCode);
  });

const bookSchema = z.object({
  fullName: z.string().trim().min(5).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  dialCode: z.string().regex(/^\+\d{1,4}$/),
  phoneCountry: z.string().trim().min(2).max(10),
  phoneLocal: z.string().trim().min(6).max(25),
  countryCode: z.string().trim().min(2).max(10),
  modality: z.enum(["online", "onsite"]),
  startIso: z.string().datetime({ offset: true }),
  timezone: z.string().min(3).max(60),
});

/** Public by design; returns only the caller's own new appointment, never an existing one. */
export const bookCallInterview = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => bookSchema.parse(v))
  .handler(async ({ data }) => {
    const { bookCallSlot } = await import("./call-booking.server");
    return bookCallSlot(data);
  });
