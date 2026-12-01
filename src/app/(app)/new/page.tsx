import { requireUser } from "@/lib/auth";
import { aiConfigured } from "@/lib/ai/listing";
import { SnapAndList } from "./snap";

export default async function NewItemPage() {
  await requireUser();
  return <SnapAndList aiReady={aiConfigured()} />;
}
