import type { Metadata } from "next";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { titleOf } from "@/lib/courses";
import { Play } from "@/ui/Play";

type Props = { params: Promise<{ course: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => index.map((c) => ({ course: c.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course } = await params;
  const it = (index as CourseSummary[]).find((c) => c.id === course);
  return { title: it && titleOf(it, "cs") };
}

export default async function Page({ params }: Props) {
  const { course } = await params;
  return <Play courseId={course} />;
}
