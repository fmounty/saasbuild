import { CompanyFooter } from "@/components/CompanyFooter";

export default function Home() {
  return (
    <>
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-24">
        <h1 className="text-4xl font-semibold tracking-tight">Release notes from your merged pull requests</h1>
        <p className="text-lg text-muted">
          Mergeletter drafts two versions of every change, one for engineers and one for customers. Nothing is
          published until someone on your team approves it.
        </p>
        <div className="flex gap-3">
          <a href="/signup" className="inline-flex min-h-11 items-center rounded-[var(--r-md)] bg-accent px-4 font-medium text-accent-fg">
            Create an account
          </a>
          <a href="/login" className="inline-flex min-h-11 items-center rounded-[var(--r-md)] border border-line px-4">
            Sign in
          </a>
        </div>
      </main>
      <CompanyFooter />
    </>
  );
}
