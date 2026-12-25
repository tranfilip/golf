import { pageMeta, pageTitles } from "@/lib/meta";
import { Home } from "@/ui/Home";

export const metadata = pageMeta("cs");

export default function Page() {
  return <Home titles={pageTitles()} />;
}
