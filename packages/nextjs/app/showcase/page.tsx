import type { Metadata } from "next";
import { Showcase } from "~~/app/showcase/Showcase";

export const metadata: Metadata = {
  title: "Interface specimen",
  description: "Interactive Clearance Card interface specimen, with a one-click before and after comparison.",
};

export default function ShowcasePage() {
  return <Showcase />;
}
