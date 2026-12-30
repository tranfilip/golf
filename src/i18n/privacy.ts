/** What the game does with personal data. Only the pages with this text load it, so the game itself does not carry it around. */
import type { Lang } from "@/lib/storage";

/**
 * Who runs the game and where to write about personal data. The law wants both to stand here. They show on the page as soon as
 * they are filled in.
 */
export const OPERATOR = { name: "", contact: "" };

type Part = { title: string; text?: string[]; list?: string[]; after?: string[] };
export type Privacy = { title: string; date: string; operator: (name: string, contact: string) => string; parts: Part[] };

export const PRIVACY: Record<Lang, Privacy> = {
  cs: {
    title: "Ochrana osobních údajů",
    date: "Platí od 30. prosince 2026.",
    operator: (name, contact) => `Hru Golfingers na adrese golfingers.app provozuje ${name}. Ve věcech osobních údajů piš na ${contact}.`,
    parts: [
      {
        title: "Hraní bez účtu",
        text: [
          "Hrát se dá bez účtu. Skóre, zápis ran, úspěchy, rozehraná kola, šatník a nastavení se pak ukládají jen v tvém prohlížeči a nikam se neposílají. Smažeš je tím, že v prohlížeči smažeš data stránky.",
        ],
      },
      {
        title: "Co ukládá účet",
        text: ["Účet je dobrovolný a slouží k tomu, aby tvoje data byla ve všech tvých zařízeních. Ukládá se v něm:"],
        list: [
          "e-mail, na který chodí přihlašovací kód a záložní odkaz, a čas založení účtu a posledního přihlášení,",
          "při přihlášení přes Google taky tvoje jméno a další údaje popsané níž,",
          "přezdívka, pokud si ji zvolíš, a čas její poslední změny,",
          "nejlepší skóre a odehraná kola: hřiště, počet ran na jamkách a čas dohrání,",
          "zápis ran pro statistiky: hůl, délka rány, odkud a kam míček letěl, počasí a denní doba ve hře,",
          "úspěchy a datum jejich splnění,",
          "rozehraná kola,",
          "šatník: postava, oblečení, headcovery a míček i s číslem a iniciálami, které na něj napíšeš,",
          "nastavení hry kromě kvality grafiky.",
        ],
        after: [
          "Přezdívku může vidět kdokoli. Všechno ostatní vidíš jen ty a provozovatel hry, který se stará o databázi. Data z účtu neprodáváme a nepoužíváme je k reklamě.",
          "Účet zpracováváme proto, abychom ti mohli poskytovat službu, kvůli které ho zakládáš (čl. 6 odst. 1 písm. b GDPR).",
        ],
      },
      {
        title: "Přihlášení přes Google",
        text: [
          "Místo kódu z e-mailu se můžeš přihlásit přes Google. Heslo zadáváš jen Googlu, hra ho nikdy neuvidí. Google se dozví, že se do hry přihlašuješ, a nakládá s tím podle svých zásad ochrany soukromí.",
          "Od Googlu bereme e-mail a jméno. E-mail určuje tvůj účet: když se stejnou adresou přihlásíš kódem, je to pořád jeden účet. Z křestního jména ti navrhneme přezdívku. Ostatní ji uvidí, až když ji uložíš, a můžeš si zvolit jinou.",
          "Spolu s nimi Google předává i číslo tvého účtu u Googlu, podle kterého tě příště pozná přihlašování, a odkaz na profilový obrázek. Obojí se uloží k účtu, obrázek ale hra nepoužívá. K poště, kontaktům ani ničemu dalšímu v účtu Google přístup nemáme.",
        ],
      },
      {
        title: "Kde data leží",
        text: [
          "Databázi a přihlašování provozuje pro hru Supabase. Data leží v datovém centru ve Frankfurtu nad Mohanem, tedy v Evropské unii. Supabase si při přihlašování a ukládání zapisuje technické údaje, například IP adresu, kvůli bezpečnosti a omezení zneužití.",
          "Přihlašovací e-mail rozesílá poskytovatel e-mailových služeb, který k tomu dostane jen tvou adresu a obsah zprávy.",
        ],
      },
      {
        title: "Jak dlouho a jak účet smazat",
        text: [
          "Data v účtu zůstávají, dokud účet nesmažeš. Smažeš ho přímo ve hře: na úvodní stránce otevři Profil, v něm záložku Účet a zvol Smazat účet. Hned tím zmizí e-mail, jméno a další údaje od Googlu, přezdívka i všechna uložená data. Pokud existuje záloha databáze, zmizí z ní, až ji přepíše novější.",
          "Skóre uložené v prohlížeči po smazání účtu zůstane, dokud v něm nesmažeš data stránky.",
        ],
      },
      {
        title: "Co se posílá i bez účtu",
        list: [
          "Stránky hry běží na serverech společnosti Vercel, která při načtení vidí tvou IP adresu a údaje o prohlížeči.",
          "Návštěvnost a rychlost hry měří Vercel Web Analytics a Speed Insights. Nepoužívají cookies a jednotlivé hráče nepoznávají. Kód ani odkaz, kterým se přihlašuješ, se do měření nedostane. Měříme z oprávněného zájmu na tom, aby hra fungovala (čl. 6 odst. 1 písm. f GDPR).",
          "Skutečné počasí na hřišti posílá Open-Meteo.com, které přitom vidí tvou IP adresu a polohu hřiště, ne tvoji. V nastavení se dá skutečné počasí vypnout.",
          "Když se ve hře něco pokazí, pošle se hlášení o chybě službě Sentry (Functional Software, Inc.), která ho ukládá v datovém centru v Evropské unii. Je v něm text chyby a místo v kódu, čas, verze hry, adresa stránky bez údajů za otazníkem, typ prohlížeče a systému a to, jestli se zrovna hrála jamka. U přihlášeného hráče je v něm i kód vypočítaný z čísla účtu, aby se poznalo, kolika hráčů se chyba týká. E-mail, přezdívka ani skóre v něm nejsou. Zhruba u jednoho načtení z dvaceti se pošle také to, jak dlouho stránka nabíhala. Sentry při spojení vidí tvou IP adresu, ale říkáme mu, ať ji k hlášení neukládá. Děláme to z oprávněného zájmu na tom, aby hra fungovala (čl. 6 odst. 1 písm. f GDPR).",
        ],
      },
      {
        title: "Tvoje práva",
        text: [
          "Můžeš chtít vědět, jaká data o tobě máme, dostat jejich kopii, nechat je opravit nebo smazat, omezit jejich zpracování a vznést proti němu námitku. Když se ti nebude zdát, jak s daty zacházíme, můžeš si stěžovat u Úřadu pro ochranu osobních údajů (uoou.gov.cz).",
        ],
      },
    ],
  },
  en: {
    title: "Privacy policy",
    date: "In force since 30 December 2026.",
    operator: (name, contact) => `The game Golfingers at golfingers.app is run by ${name}. For anything about personal data write to ${contact}.`,
    parts: [
      {
        title: "Playing without an account",
        text: [
          "You can play without an account. Scores, the record of your shots, achievements, rounds in progress, the wardrobe and the settings are then stored only in your browser and are not sent anywhere. You delete them by deleting the data of the site in your browser.",
        ],
      },
      {
        title: "What an account stores",
        text: ["An account is voluntary. It is there so that you have your data on all your devices. It stores:"],
        list: [
          "the email address that sign-in codes and backup links go to, and when the account was created and last signed in to,",
          "if you sign in with Google, also your name and the other data described below,",
          "your nickname, if you pick one, and when you last changed it,",
          "best scores and rounds played: the course, the strokes on each hole and when you finished,",
          "the record of your shots for the statistics: the club, the length, where the ball went from and to, the weather and the time of day in the game,",
          "achievements and the day you earned them,",
          "rounds in progress,",
          "the wardrobe: the golfer, clothes, headcovers and the ball with the number and initials you put on it,",
          "the settings of the game except the graphics quality.",
        ],
        after: [
          "Anybody can see your nickname. Everything else can be seen only by you and by the operator of the game, who looks after the database. We do not sell data from accounts or use them for advertising.",
          "We process the account in order to provide the service you asked for by creating it (Article 6(1)(b) GDPR).",
        ],
      },
      {
        title: "Signing in with Google",
        text: [
          "Instead of a code from an email you can sign in with Google. You give your password only to Google, the game never sees it. Google learns that you are signing in to the game and treats that according to its own privacy policy.",
          "From Google we take your email address and your name. The email address decides which account is yours: if you sign in by code with the same address, it is still one account. We suggest a nickname made from your first name. Others see it only once you save it, and you can pick another one.",
          "Along with them Google passes on the number of your Google account, by which the sign-in recognises you the next time, and a link to your profile picture. Both are stored with the account, but the game does not use the picture. We have no access to your mail, contacts or anything else in your Google account.",
        ],
      },
      {
        title: "Where the data are",
        text: [
          "Supabase runs the database and the sign-in for the game. The data are in a data centre in Frankfurt am Main, in the European Union. When you sign in or save something, Supabase logs technical data such as your IP address for security and to limit abuse.",
          "Sign-in emails are sent by an email service provider, who gets nothing but your address and the content of the message.",
        ],
      },
      {
        title: "How long, and how to delete the account",
        text: [
          "The data stay in the account until you delete it. You can do that in the game: open Profile on the home page, go to Account and choose Delete account. Your email, your name and the other data from Google, your nickname and all stored data are gone at once. If there is a backup of the database, they disappear from it when a newer one replaces it.",
          "Scores stored in your browser stay there after the account is deleted, until you delete the data of the site.",
        ],
      },
      {
        title: "What is sent even without an account",
        list: [
          "The game is served by Vercel, who see your IP address and details of your browser when a page loads.",
          "Vercel Web Analytics and Speed Insights measure visits and how fast the game is. They use no cookies and do not recognise individual players. The code or link you sign in with never gets into them. We measure because of our legitimate interest in a game that works (Article 6(1)(f) GDPR).",
          "Real weather at a course comes from Open-Meteo.com, who see your IP address and the location of the course, not yours. You can turn real weather off in the settings.",
          "When something in the game breaks, an error report goes to Sentry (Functional Software, Inc.), who store it in a data centre in the European Union. It has the text of the error and its place in the code, the time, the version of the game, the address of the page without anything after the question mark, the type of your browser and system, and whether a hole was being played. If you are signed in, it also has a code computed from your account number, so that we know how many players have the same error. Your e-mail, nickname and scores are not in it. About one page load in twenty also sends how long the page took to load. Sentry sees your IP address when your browser connects, but we tell them not to store it with the report. We do this because of our legitimate interest in a game that works (Article 6(1)(f) GDPR).",
        ],
      },
      {
        title: "Your rights",
        text: [
          "You can ask what data we have about you, get a copy, have them corrected or deleted, restrict their processing and object to it. If you do not like how we treat your data, you can complain to the Czech Office for Personal Data Protection (uoou.gov.cz) or to the authority in your country.",
        ],
      },
    ],
  },
};
