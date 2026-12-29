import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, CheckCircle2, Clock3, ExternalLink, Headphones, Video } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { RETAKE_LINKS } from "@/lib/candidate-emails";
import { TENSE_GUIDES } from "@/lib/grammar";

export const Route = createFileRoute("/grammar")({
  head: () => ({ meta: [
    { title: "Grammar Tenses & Interview Preparation — E4CC" },
    { name: "description", content: "Your E4CC grammar review: clear tense examples, video lessons and the mandatory grammar test before your Coach interview." },
    { property: "og:title", content: "Grammar Tenses — E4CC" },
    { property: "og:description", content: "Review, practice and get ready to teach. Your English Coach interview preparation in one place." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: GrammarPage,
});

function ResourceLink({ name, url }: { name: string; url: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium text-navy transition-colors hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary">
    <span className="min-w-0">{name}</span><ExternalLink className="size-4 shrink-0 text-primary" aria-hidden="true" />
  </a>;
}

function GrammarPage() {
  const extras = RETAKE_LINKS.grammarReinforcement.filter(([name]) => !TENSE_GUIDES.some((guide) => guide.name === name));
  return <main className="min-h-screen border-t-4 border-primary bg-background text-foreground">
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
      <BrandMark className="h-8 sm:h-10" />
      <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Coach preparation</span>
    </header>
    <div className="mx-auto max-w-6xl px-5 pb-12 sm:px-8">
      <section className="rounded-2xl bg-navy px-6 py-9 text-navy-foreground sm:px-10 sm:py-12">
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest"><BookOpen className="size-4" aria-hidden="true" /> E4CC learning guide</span>
        <h1 className="mt-4 text-4xl font-bold leading-tight sm:text-5xl">Grammar Tenses</h1>
        <p className="mt-2 text-lg font-medium">Review. Practice. Get ready to teach.</p>
        <p className="mt-4 max-w-2xl text-sm leading-6 opacity-90">Everything you need to review before your LIVE ZOOM INTERVIEW. Practice explaining each tense clearly, with a simple example, as if you were teaching a class.</p>
      </section>
      <section aria-label="Mandatory grammar test" className="my-6 grid gap-5 rounded-xl border border-primary/30 bg-accent p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6">
        <div><div className="flex items-center gap-2 text-sm font-bold text-primary"><CheckCircle2 className="size-4" aria-hidden="true" /> REQUIRED BEFORE YOUR INTERVIEW</div>
          <h2 className="mt-2 text-xl font-bold text-navy">Remember to take your Grammar Test</h2>
          <p className="mt-2 text-sm text-muted-foreground">Complete it before your interview. If you receive an email from TestGorilla, check your Spam or Junk folder too.</p>
          <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium"><Clock3 className="size-4" aria-hidden="true" /> Approximately 12 minutes</span>
        </div>
        <Button asChild className="w-full sm:w-auto"><a href={RETAKE_LINKS.grammarTest} target="_blank" rel="noopener noreferrer">Take the Grammar Test <ArrowRight className="size-4" aria-hidden="true" /></a></Button>
      </section>
      <Accordion type="multiple" defaultValue={["tenses"]}>
        <AccordionItem value="tenses">
          <AccordionTrigger className="text-xl font-bold text-navy">Grammar Tenses &amp; Examples</AccordionTrigger>
          <AccordionContent>
            <p className="mb-5 text-sm text-muted-foreground">Start with the use, review the structure, then say your own example aloud. Open a video when you need more practice.</p>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {TENSE_GUIDES.map((guide) => {
                const video = RETAKE_LINKS.grammarReinforcement.find(([name]) => name === guide.name);
                return <article key={guide.name} className="flex flex-col rounded-xl border border-border bg-card p-5">
                  <h3 className="text-base font-bold text-navy">{guide.name}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{guide.use}</p>
                  <p className="mt-3 text-xs font-medium leading-5">{guide.form}</p>
                  <p className="my-4 rounded-lg bg-secondary px-3 py-2 text-sm italic text-navy">“{guide.example}”</p>
                  {video && <a className="mt-auto inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline" href={video[1]} target="_blank" rel="noopener noreferrer"><Video className="size-4" aria-hidden="true" /> Watch {guide.name}</a>}
                </article>;
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="essentials">
          <AccordionTrigger className="text-xl font-bold text-navy">More Grammar Topics</AccordionTrigger>
          <AccordionContent><p className="mb-4 text-sm text-muted-foreground">Strengthen your verb forms, conditionals and everyday grammar.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{extras.map(([name, url]) => <ResourceLink key={name} name={name} url={url} />)}</div></AccordionContent>
        </AccordionItem>
        <AccordionItem value="pronunciation">
          <AccordionTrigger className="text-xl font-bold text-navy">Pronunciation Practice · Optional</AccordionTrigger>
          <AccordionContent><p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"><Headphones className="size-4 shrink-0" aria-hidden="true" /> Listen, repeat and practice speaking clearly.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{RETAKE_LINKS.pronunciation.map(([name, url]) => <ResourceLink key={name} name={name} url={url} />)}</div></AccordionContent>
        </AccordionItem>
        <AccordionItem value="interview">
          <AccordionTrigger className="text-xl font-bold text-navy">Get Ready for Your Interview</AccordionTrigger>
          <AccordionContent>
            <p className="mb-4 text-sm leading-6 text-muted-foreground">Join using a laptop or desktop computer with a working camera and microphone. Mobile phones are not allowed. Review the video for your position and prepare a short sample class. Have your updated resume and work references ready.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <ResourceLink name="Interview Preparation Tips" url={RETAKE_LINKS.interviewPrepTips} />
              <ResourceLink name="Online Sample Class" url={RETAKE_LINKS.sampleClassOnline} />
              <ResourceLink name="Onsite Sample Class" url={RETAKE_LINKS.sampleClassOnsite} />
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2"><ResourceLink name="Grammar Reference · Getting Started" url={RETAKE_LINKS.grammarTopicsGettingStarted} /><ResourceLink name="Grammar Reference · Review Topics" url={RETAKE_LINKS.grammarTopicsReview} /></div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <footer className="mt-8 flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground"><span>E4CC Recruitment Team · Your preparation, in one place.</span><Link to="/" className="font-medium text-navy hover:underline">Explore the Coach opportunity →</Link></footer>
    </div>
  </main>;
}
