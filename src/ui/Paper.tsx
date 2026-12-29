import Link from "next/link";
import { OPERATOR, PRIVACY } from "@/i18n/privacy";
import { translate } from "@/i18n/text";
import { pathOf } from "@/lib/address";
import type { Lang } from "@/lib/storage";

/** The page about personal data. It is only text, the server puts it together and nothing of the game comes with it. */
export function Paper({ lang }: { lang: Lang }) {
  const { title, date, operator, parts } = PRIVACY[lang];
  return (
    <main className="paper" lang={lang}>
      <article>
        <Link className="btn" href={pathOf(lang)} prefetch={false}>{translate(lang, "privacy.back")}</Link>
        <h1>{title}</h1>
        <p className="note">{date}</p>
        {OPERATOR.name && OPERATOR.contact && <p>{operator(OPERATOR.name, OPERATOR.contact)}</p>}
        {parts.map((part) => (
          <section key={part.title}>
            <h2>{part.title}</h2>
            {part.text?.map((text) => <p key={text}>{text}</p>)}
            {part.list && <ul>{part.list.map((text) => <li key={text}>{text}</li>)}</ul>}
            {part.after?.map((text) => <p key={text}>{text}</p>)}
          </section>
        ))}
      </article>
    </main>
  );
}
