import type { Metadata } from "next";
import { courseOf, courses, pageMeta, pageTitles } from "@/lib/meta";
import { Play } from "@/ui/Play";

type Props = { params: Promise<{ course: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => courses.map((c) => ({ course: c.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return pageMeta("cs", courseOf((await params).course));
}

export default async function Page({ params }: Props) {
  const { course } = await params;
  return <Play courseId={course} titles={pageTitles(courseOf(course))} />;
}
