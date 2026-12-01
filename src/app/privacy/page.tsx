import type { Metadata } from "next";
import Link from "next/link";
import { AppMark } from "@/components/id-mark";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How IndypenDance handles your data",
};

// Public page (no sign-in), linked from the Google Play listing.
const UPDATED = "1 December 2026";

export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim();
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
      <Link href="/" className="mb-8 flex items-center gap-3">
        <AppMark size={36} />
        <span className="text-lg font-semibold tracking-tight">IndypenDance</span>
      </Link>

      <article className="prose-doc space-y-6 text-[15px] leading-relaxed text-stone-700">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Privacy policy</h1>
          <p className="mt-1 text-sm text-stone-500">Last updated {UPDATED}</p>
        </header>

        <Section title="Who we are">
          <p>
            IndypenDance is the Indywall team’s private workspace for tasks, docs, to-dos, calendar and sales leads.
            It is available on the web and as an Android app, which opens the same site. This policy covers both.
          </p>
          <p>
            There is no public sign-up. An administrator creates an account for each team member, and only people with an
            account can sign in.
          </p>
        </Section>

        <Section title="What we collect">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Account details:</strong> your name, work email address, role, and a password. The password is
              stored only as a one-way hash; nobody can read it.
            </li>
            <li>
              <strong>What you and your team add:</strong> tasks, comments, docs, to-dos, calendar events and leads,
              including contact details of business leads that the team enters.
            </li>
            <li>
              <strong>Sign-in sessions and connections:</strong> a cookie that keeps you signed in, and tokens for apps
              you connect yourself, such as Claude. Tokens are stored only as hashes.
            </li>
            <li>
              <strong>Notifications:</strong> if you turn on notifications, your device’s push subscription and a short
              device label, so reminders reach the right phone or browser.
            </li>
            <li>
              <strong>Google Calendar (optional):</strong> if you connect it, your Google email and a read-only access token,
              used only to show your own events inside IndypenDance. We never change your Google Calendar.
            </li>
            <li>
              <strong>Technical logs:</strong> our hosting provider records standard request logs (such as IP address,
              time and page requested) to keep the service running and secure.
            </li>
          </ul>
          <p>
            We do not collect your location, contacts, photos or files on your device. The app has no ads, and does not
            use analytics or tracking.
          </p>
        </Section>

        <Section title="How we use it">
          <p>
            Only to run IndypenDance for the team: to sign you in, show and save your work, send the reminders you asked for,
            and keep the service secure. We do not sell your data, use it for advertising, or share it with anyone outside
            the team, except the service providers below.
          </p>
        </Section>

        <Section title="Where it is stored">
          <p>
            The app runs on Google Cloud (Cloud Run) and the data is kept in a managed PostgreSQL database at Neon. Both
            process data only on our behalf. All traffic is encrypted in transit (HTTPS), and data is encrypted at rest by
            these providers. Push notifications are delivered through your browser’s or phone’s own push service.
          </p>
        </Section>

        <Section title="Who can see your data">
          <p>
            Team projects, tasks, docs and leads are shared with the rest of the team. Your to-dos and personal calendar
            events are private to you. Administrators can manage accounts and switch off access.
          </p>
        </Section>

        <Section title="How long we keep it">
          <p>
            For as long as your account is active. When you leave the team or ask us to delete your account, we delete your
            account details, sessions, tokens, notification settings and Google connection. Work you shared with the team
            (such as tasks and docs) may stay with the team.
          </p>
        </Section>

        <Section title="Your choices">
          <ul className="list-disc space-y-2 pl-5">
            <li>Turn notifications off at any time in Settings.</li>
            <li>Disconnect Google Calendar or Claude at any time in Settings.</li>
            <li>Ask to see, correct or delete your data, or to have your account deleted.</li>
          </ul>
        </Section>

        <Section title="Children">
          <p>IndypenDance is a work tool for adults and is not meant for children.</p>
        </Section>

        <Section title="Contact">
          <p>
            For any privacy question or a request to delete your account, contact your IndypenDance administrator
            {contact ? (
              <>
                {" "}or email{" "}
                <a className="text-link underline" href={`mailto:${contact}`}>
                  {contact}
                </a>
              </>
            ) : (
              " or use the developer contact email on our Google Play listing"
            )}
            .
          </p>
          <p>If this policy changes, we will update this page and the date at the top.</p>
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      {children}
    </section>
  );
}
