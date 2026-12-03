import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check, ClipboardList, RefreshCw, Video, Zap } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Become an English Coach — E4CC" },
      { name: "description", content: "Your next opportunity starts at E4CC. Apply to become an English Coach with your basic information and two short video answers." },
      { property: "og:title", content: "Become an English Coach — E4CC" },
      { property: "og:description", content: "Your English. Your Talent. Your Next Opportunity. Complete your profile and record two short video answers to apply at E4CC." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Welcome,
});

const STEPS = [
  { icon: ClipboardList, title: "Complete Your Profile", text: "Enter your basic information." },
  { icon: Video, title: "Show Us Your English", text: "Record two short video answers." },
  { icon: Check, title: "You're All Set!", text: "Submit your application for review." },
];

function Welcome() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) =>
      setSignedIn(Boolean(session)),
    );
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <main className="flex min-h-[100svh] flex-col border-t-4 border-primary bg-card text-card-foreground">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:px-8 sm:py-4">
        <BrandMark className="h-8 sm:h-9" />
        <Button asChild variant="ghost" size="sm" className="shrink-0 text-xs text-muted-foreground sm:text-sm">
          {signedIn ? <Link to="/dashboard">Go to dashboard</Link> : <Link to="/auth">Recruiter Login</Link>}
        </Button>
      </header>

      <div className="flex w-full flex-1 flex-col justify-center">
        <section aria-labelledby="welcome-heading" className="mx-auto w-full max-w-4xl px-4 pb-2 pt-1 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700 sm:px-8 sm:pb-6 sm:pt-3">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2.5 py-1 text-[10px] font-bold tracking-normal text-navy sm:gap-2 sm:px-3 sm:py-1.5 sm:text-xs">
            <Zap className="h-3.5 w-3.5 text-primary sm:h-4 sm:w-4" aria-hidden="true" /> QUICK &amp; EASY APPLICATION
          </span>
          <h1 id="welcome-heading" className="mt-2 text-[clamp(1.35rem,6vw,2.65rem)] font-bold leading-[1.05] tracking-normal text-navy sm:mt-4 sm:leading-[1.12]">
            Your English. Your Talent.<br />
            <span className="text-primary">Your Next Opportunity.</span>
          </h1>
          <p className="mt-2 text-sm font-semibold leading-5 text-navy sm:mt-3 sm:text-xl sm:leading-7">Become an English Coach at E4CC!</p>
          <p className="mx-auto mt-1.5 max-w-xl text-[11px] leading-4 text-muted-foreground sm:mt-2.5 sm:text-sm sm:leading-6">
            Apply in just a few minutes! Simply enter your basic information and record two short video answers in English directly from your phone or computer.
          </p>
          <p className="mt-2 text-[11px] font-semibold leading-4 text-navy sm:mt-3 sm:text-sm sm:leading-5">No long forms. No complicated steps.</p>
          <div className="mx-auto mt-2.5 max-w-sm sm:mt-4">
            <Button asChild size="lg" className="group h-10 w-full rounded-lg text-sm font-bold motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 sm:h-12 sm:text-base">
              <Link to="/apply">Start My Application <ArrowRight className="ml-2 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden="true" /></Link>
            </Button>
            <p className="mt-1 text-[11px] font-medium text-muted-foreground sm:mt-2 sm:text-xs">Your next opportunity starts here!</p>
          </div>
        </section>

        <section aria-label="Application steps" className="mx-auto w-full max-w-5xl px-4 sm:px-8">
          <ol className="grid gap-1.5 sm:grid-cols-3 sm:gap-4">
            {STEPS.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="flex items-center gap-2.5 rounded-md border border-border bg-secondary/40 px-2.5 py-1 sm:items-start sm:gap-3 sm:rounded-lg sm:p-4">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-card text-primary sm:h-9 sm:w-9">
                  <Icon className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 sm:block">
                    <span className="text-[10px] font-bold text-muted-foreground sm:text-xs">STEP {index + 1}</span>
                    <h2 className="text-[13px] font-semibold leading-4 tracking-normal text-navy sm:mt-1 sm:text-base sm:leading-snug">{title}</h2>
                  </div>
                  <p className="mt-0 text-[11px] leading-4 text-muted-foreground sm:mt-1 sm:text-xs sm:leading-5">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Retake" className="mx-auto mt-2 w-full max-w-5xl border-t border-border px-4 pt-2 text-center sm:mt-5 sm:px-8 sm:pt-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Already applied and eligible for a Retake?</p>
          <Button asChild variant="ghost" className="mt-0 h-7 text-xs text-navy sm:h-9 sm:text-sm">
            <Link to="/retake"><RefreshCw className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" /> Continue My Retake <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" /></Link>
          </Button>
        </section>
        <footer className="mx-auto w-full max-w-xl px-4 pb-1 pt-1 text-center sm:pb-3">
          <p className="text-[10px] leading-4 text-muted-foreground sm:text-xs sm:leading-5">Make sure your camera and microphone are working. Videos must be recorded directly on this platform.</p>
        </footer>
      </div>
    </main>
  );
}
