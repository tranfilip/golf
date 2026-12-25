import { pageMeta, pageTitles } from "@/lib/meta";
import { Home } from "@/ui/Home";

export const metadata = pageMeta("en");

export default function Page() {
  return <Home titles={pageTitles()} />;
}
