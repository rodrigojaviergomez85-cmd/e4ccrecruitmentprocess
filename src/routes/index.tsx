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
    <main className="min-h-screen border-t-4 border-primary bg-card text-card-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5 sm:px-8 sm:py-7">
        <BrandMark className="h-9 sm:h-11" />
        <Button asChild variant="ghost" size="sm" className="shrink-0 text-muted-foreground">
          {signedIn ? <Link to="/dashboard">Go to dashboard</Link> : <Link to="/auth">Recruiter Login</Link>}
        </Button>
      </header>

      <section aria-labelledby="welcome-heading" className="mx-auto max-w-4xl px-5 pb-7 pt-5 text-center sm:px-8 sm:pb-10 sm:pt-10 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
        <span className="inline-flex items-center gap-2 rounded-md bg-secondary px-3 py-2 text-xs font-bold tracking-normal text-navy">
          <Zap className="h-4 w-4 text-primary" aria-hidden="true" /> QUICK &amp; EASY APPLICATION
        </span>
        <h1 id="welcome-heading" className="mt-5 text-3xl font-bold leading-tight tracking-normal text-navy sm:mt-6 sm:text-5xl sm:leading-tight">
          Your English. Your Talent.<br />
          <span className="text-primary">Your Next Opportunity.</span>
        </h1>
        <p className="mt-4 text-lg font-semibold text-navy sm:text-2xl">Become an English Coach at E4CC!</p>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Apply in just a few minutes! Simply enter your basic information and record two short video answers in English directly from your phone or computer.
        </p>
        <p className="mt-4 text-sm font-semibold text-navy sm:text-base">No long forms. No complicated steps.</p>
        <div className="mx-auto mt-5 max-w-sm sm:mt-6">
          <Button asChild size="lg" className="group h-14 w-full rounded-lg text-base font-bold motion-safe:transition-transform motion-safe:hover:-translate-y-0.5">
            <Link to="/apply">Start My Application <ArrowRight className="ml-2 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden="true" /></Link>
          </Button>
          <p className="mt-3 text-xs font-medium text-muted-foreground sm:text-sm">Your next opportunity starts here!</p>
        </div>
      </section>

      <section aria-label="Application steps" className="mx-auto max-w-5xl px-5 sm:px-8">
        <ol className="grid gap-3 sm:grid-cols-3 sm:gap-5">
          {STEPS.map(({ icon: Icon, title, text }, index) => (
            <li key={title} className="flex items-center gap-4 rounded-lg border border-border bg-secondary/40 p-4 sm:items-start sm:p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-card text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <span className="text-xs font-bold text-muted-foreground">STEP {index + 1}</span>
                <h2 className="mt-1 text-base font-semibold leading-snug tracking-normal text-navy">{title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Retake" className="mx-auto mt-7 max-w-5xl border-t border-border px-5 pb-5 pt-5 text-center sm:mt-9 sm:px-8 sm:pt-6">
        <p className="text-sm text-muted-foreground">Already applied and eligible for a Retake?</p>
        <Button asChild variant="ghost" className="mt-1 text-navy">
          <Link to="/retake"><RefreshCw className="h-4 w-4" aria-hidden="true" /> Continue My Retake <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </Button>
      </section>
      <footer className="mx-auto max-w-xl px-5 pb-7 text-center">
        <p className="text-xs leading-relaxed text-muted-foreground">Make sure your camera and microphone are working. Videos must be recorded directly on this platform.</p>
      </footer>
    </main>
  );
}
