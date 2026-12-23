import Link from "next/link";
import cs from "@/i18n/cs.json";

export default function NotFound() {
  return (
    <main className="notice">
      <h1>{cs.notFound}</h1>
      <Link className="btn" href="/">{cs["done.home"]}</Link>
    </main>
  );
}
