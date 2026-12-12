import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";

/**
 * SEC-41: the ONE way to render markdown (legal pages now, AI drafts and customer changelogs later).
 * - raw HTML is dropped (skipHtml) and the tree is sanitised with a strict schema
 * - links: only https:, mailto: and same-site paths; external links get rel="noopener noreferrer nofollow"
 * - images are not allowed at all until we add an image policy
 * Never use dangerouslySetInnerHTML to show markdown (SEC-42).
 */
const schema = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter((t) => t !== "img"),
  protocols: { ...defaultSchema.protocols, href: ["https", "mailto"] },
};

export function isSafeHref(href: string | undefined): boolean {
  if (!href) return false;
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  if (href.startsWith("#")) return true;
  return /^(https:|mailto:)/i.test(href);
}

const components: Components = {
  a: ({ href, children }) => {
    if (!isSafeHref(href)) return <>{children}</>;
    const external = /^https:/i.test(href!);
    return (
      <a href={href} {...(external ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {})}>
        {children}
        {external && <span className="sr-only"> (opens in a new tab)</span>}
      </a>
    );
  },
};

export function SafeMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, schema]]} components={components} skipHtml>
      {children}
    </ReactMarkdown>
  );
}
