import Image from "next/image";
import Link from "next/link";
import cs from "@/i18n/cs.json";

export default function NotFound() {
  return (
    <main className="notice">
      <Image src="/img/golfer-shrug.webp" alt="" width={240} height={300} loading="eager" />
      <h1>{cs.notFound}</h1>
      <Link className="btn" href="/">{cs["done.home"]}</Link>
    </main>
  );
}
