import { readFile } from "node:fs/promises";
import path from "node:path";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CompanyFooter } from "./CompanyFooter";

/**
 * Renders a legal draft from docs/legal (the single source of truth, reviewed by the solicitor).
 * react-markdown builds React elements: no raw HTML, no dangerouslySetInnerHTML (SEC-41/42).
 */
export async function LegalPage({ file }: { file: string }) {
  const md = await readFile(path.join(process.cwd(), "docs", "legal", file), "utf8");
  return (
    <>
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <p role="note" className="mb-8 rounded-[var(--r-sm)] border border-danger px-3 py-2 text-danger">
          Draft: this policy is awaiting legal review and is not yet in force.
        </p>
        <article className="legal">
          <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
            {md}
          </ReactMarkdown>
        </article>
      </main>
      <CompanyFooter />
    </>
  );
}
