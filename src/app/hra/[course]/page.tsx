import type { Metadata } from "next";
import index from "@/game/course/index.json";
import { Play } from "@/ui/Play";

type Props = { params: Promise<{ course: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => index.map((c) => ({ course: c.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course } = await params;
  return { title: index.find((c) => c.id === course)?.name };
}

export default async function Page({ params }: Props) {
  const { course } = await params;
  return <Play courseId={course} />;
}
