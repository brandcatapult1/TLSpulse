import { redirect } from "next/navigation";
import { RequestsPage } from "@/components/requests/RequestsPage";
import { requireUserPage } from "@/lib/auth";

export default async function Page() {
  const user = await requireUserPage();
  if (user.role !== "ADMIN" && user.role !== "REQUESTER") redirect("/");
  return <RequestsPage isAdmin={user.role === "ADMIN"} />;
}
