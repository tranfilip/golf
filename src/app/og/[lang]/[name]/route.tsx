import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { translate } from "@/i18n/text";
import { titleOf, whereOf } from "@/lib/courses";
import { fileUrl } from "@/lib/files";
import { courseOf, courses, LANGS, OG } from "@/lib/meta";
import type { Lang } from "@/lib/storage";

/** Previews of links, drawn once while the game is being built. A jpg, because the services that show them leave out large files. */
export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => LANGS.flatMap((lang) => ["home", ...courses.map((c) => c.id)].map((id) => ({ lang, name: `${id}.jpg` })));

const read = (path: string) => readFile(join(/* turbopackIgnore: true */ process.cwd(), path));
const FONTS = "node_modules/@fontsource";
/** Each file has only a part of the letters, what is missing in one comes from the next. */
const font = async (family: string, name: string, weight: 700 | 800) =>
  Promise.all(["latin", "latin-ext"].map(async (part) => ({
    name: `${name} ${part}`, weight, style: "normal" as const, data: await read(`${FONTS}/${family}/files/${family}-${part}-${weight}-normal.woff`),
  })));
const fonts = Promise.all([font("barlow-condensed", "Head", 800), font("barlow", "Body", 700)]).then((all) => all.flat());
const [HEAD, BODY] = ["Head latin, Head latin-ext", "Body latin, Body latin-ext"];
const INK = "#17322c";
/** Letters of a name that fit beside each other, a longer one is written smaller. */
const ONE_LINE = 35;

const logo = read("public/logo.svg").then((svg) => `data:image/svg+xml;base64,${svg.toString("base64")}`);

export async function GET(_: Request, { params }: { params: Promise<{ lang: string; name: string }> }) {
  const { lang, name } = (await params) as { lang: Lang; name: string };
  const id = name.replace(/\.jpg$/, "");
  const course = courseOf(id);
  const title = course && titleOf(course, lang);
  const where = course && whereOf(course, lang);
  const word = await logo;
  const drawn = new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", color: INK, fontFamily: BODY, fontWeight: 700 }}>
        {course ? (
          <div style={{ position: "absolute", left: 48, bottom: 48, display: "flex", flexDirection: "column", padding: "30px 38px 34px", borderRadius: 32, background: "#fff", boxShadow: "0 9px 0 #d5e2d8" }}>
            <img src={word} width={282} height={26} />
            <div style={{ marginTop: 22, fontFamily: HEAD, fontWeight: 800, fontSize: Math.min(74, (74 * ONE_LINE) / title!.length), lineHeight: 1, whiteSpace: "nowrap" }}>{title}</div>
            <div style={{ marginTop: 12, fontSize: 32, lineHeight: 1.2, color: "#4b635b" }}>{where}</div>
          </div>
        ) : (
          <div style={{ position: "absolute", left: 56, bottom: 64, display: "flex", flexDirection: "column" }}>
            <img src={word} width={860} height={79} />
            <div style={{ marginTop: 24, fontSize: 40, lineHeight: 1.2 }}>{translate(lang, "app.lead")}</div>
          </div>
        )}
        {/* Courses of our own do not come from the map. */}
        {!course?.series && <div style={{ position: "absolute", right: 14, bottom: 12, padding: "3px 8px 4px", borderRadius: 6, background: "#fff", fontSize: 16, lineHeight: 1 }}>© OpenStreetMap</div>}
      </div>
    ),
    { ...OG, fonts: await fonts },
  );
  // The picture goes below the drawing, which cannot read webp itself.
  const photo = sharp(await read(`public${fileUrl(`/img/${course ? id : "preview"}.webp`)}`)).resize(OG.width, OG.height, { position: course ? "centre" : "top" });
  const jpg = await photo.composite([{ input: Buffer.from(await drawn.arrayBuffer()) }]).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg" } });
}
