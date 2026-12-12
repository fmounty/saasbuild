/**
 * Trading disclosures (COMPLIANCE §6). Placeholders until the company is registered.
 * The launch checklist blocks release while any [PLACEHOLDER] remains.
 */
export const COMPANY = {
  legalName: "[LEGAL NAME] Ltd",
  number: "[COMPANY NUMBER]",
  office: "[REGISTERED OFFICE]",
  vat: "[VAT NUMBER or “not VAT registered”]",
  email: "[hello@domain]",
  ico: "[ICO REGISTRATION]",
} as const;

export function CompanyFooter() {
  return (
    <footer className="border-t border-line px-6 py-8 text-sm text-muted">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <p>
          Mergeletter is a trading name of {COMPANY.legalName}, registered in England &amp; Wales, company no.{" "}
          {COMPANY.number}. Registered office: {COMPANY.office}. VAT: {COMPANY.vat}. ICO: {COMPANY.ico}.
        </p>
        <p>Payments are processed by Paddle.com, our Merchant of Record.</p>
        <nav aria-label="Legal">
          <ul className="flex flex-wrap gap-4">
            <li><a className="underline" href="/terms">Terms</a></li>
            <li><a className="underline" href="/privacy">Privacy</a></li>
            <li><a className="underline" href="/cookies">Cookies</a></li>
            <li><a className="underline" href="/refunds">Refunds</a></li>
            <li><a className="underline" href="/accessibility">Accessibility</a></li>
            <li><a className="underline" href={`mailto:${COMPANY.email}`}>Contact</a></li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
